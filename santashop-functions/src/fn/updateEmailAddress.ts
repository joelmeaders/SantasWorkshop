import { randomUUID } from 'node:crypto';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA, emailRecoveryMessage, type EmailChangeRecoveryDetails, type EmailChangeRequest,
} from '../models';
import {
	requireAuthenticatedUid, requireCallableData, requireEmailAddress, throwMappedAuthHttpsError, withCallableValidation,
} from '../utility/callable-validation';
import { requireRecentAuthentication } from '../utility/capabilities';
import { getErrorCode } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { requireMutationId } from './registrationMutationSupport';

const log = createFunctionLogger('updateEmailAddress');
// A crashed 60-second callable must end before another invocation can resume its Auth write.
const LEASE_MS = 120_000;
const complete = { status: 'complete', leaseExpiresAt: 0 } as const;

interface EmailChangeIntent extends Pick<EmailChangeRequest, 'mutationId' | 'emailAddress'> {
	previousEmailAddress: string;
	status: 'pending' | 'complete' | 'failed';
	attemptId: string;
	leaseExpiresAt: number;
}

function recoveryDetails(
	{ mutationId, emailAddress }: Pick<EmailChangeRequest, 'mutationId' | 'emailAddress'>, current?: string,
): EmailChangeRecoveryDetails {
	return { reason: 'email-change-incomplete', mutationId, targetEmailAddress: emailAddress, emailAddress: current ?? null };
}

function shouldProceed(
	{ mutationId, emailAddress, expectedEmailAddress }: EmailChangeRequest, current: string | undefined,
	active?: EmailChangeIntent, previous?: EmailChangeIntent,
): boolean {
	if (previous) {
		if (active?.mutationId !== mutationId) throw replaced();
		if (previous.emailAddress !== emailAddress)
			throw new HttpsError('invalid-argument', 'This operation ID belongs to a different email change.');
		if (previous.status === 'complete') {
			if (current !== emailAddress) throw new HttpsError('aborted',
				'A newer email change replaced this request. Refresh your account before trying again.');
			return false;
		}
	} else if (active?.status === 'complete' && active.emailAddress !== expectedEmailAddress) {
		throw replaced();
	}
	if (active?.status === 'pending' && (active.mutationId !== mutationId || active.leaseExpiresAt > Date.now()))
		throw new HttpsError('aborted', 'An email change is unfinished. Retry the same address after two minutes.',
			recoveryDetails(active, current));
	if (!previous && current !== expectedEmailAddress)
		throw new HttpsError('aborted', 'Your sign-in email changed. Refresh your account before trying again.');
	return true;
}

function replaced(): HttpsError {
	return new HttpsError('aborted', 'A newer email change replaced this request.');
}

export default async function updateEmailAddress(request: CallableRequest<EmailChangeRequest>): Promise<true> {
	const uid = requireAuthenticatedUid(request);
	requireRecentAuthentication(request.auth!.token);
	const data = withCallableValidation(() => {
		const record = requireCallableData(request.data);
		return {
			mutationId: requireMutationId(record['mutationId']),
			emailAddress: requireEmailAddress(record['emailAddress']),
			expectedEmailAddress: requireEmailAddress(record['expectedEmailAddress']),
		};
	});
	const { mutationId, emailAddress, expectedEmailAddress } = data;
	const db = admin.firestore();
	const auth = admin.auth();
	const userRef = db.doc(COLLECTION_SCHEMA.users + '/' + uid);
	const changes = userRef.collection('emailChanges');
	const stateRef = changes.doc('state');
	const receiptRef = changes.doc(mutationId);
	const attemptId = randomUUID();
	const readEmail = async (): Promise<string | undefined> => (await auth.getUser(uid)).email?.toLowerCase();
	const current = await readEmail();
	const intent = await db.runTransaction(async (tx) => {
		const [state, receipt] = await Promise.all([tx.get(stateRef), tx.get(receiptRef)]);
		const previous = receipt.data() as EmailChangeIntent | undefined;
		if (!shouldProceed(data, current, state.data() as EmailChangeIntent | undefined, previous)) return undefined;
		await assertRegistrationReviewAllowed(db, { uid, email: current, additionalEmail: emailAddress }, tx);
		const pending: EmailChangeIntent = {
			mutationId, emailAddress, attemptId, status: 'pending', leaseExpiresAt: Date.now() + LEASE_MS,
			previousEmailAddress: previous?.previousEmailAddress ?? expectedEmailAddress,
		};
		tx.set(stateRef, pending);
		tx.set(receiptRef, pending);
		return pending;
	});
	if (!intent) return true;

	try {
		const active = await stateRef.get();
		if (active.data()?.['attemptId'] !== attemptId || intent.leaseExpiresAt <= Date.now())
			throw new HttpsError('aborted', 'This email change must be retried before continuing.');
		const actual = await readEmail();
		if (actual !== emailAddress) {
			if (actual !== intent.previousEmailAddress)
				throw new HttpsError('aborted', 'Your sign-in email changed during this request.');
			await auth.updateUser(uid, { email: emailAddress });
		}

		const registrationRef = db.doc(COLLECTION_SCHEMA.registrations + '/' + uid);
		const indexRef = db.doc(COLLECTION_SCHEMA.registrationSearchIndex + '/' + uid);
		const [state, registration, index] = await db.getAll(stateRef, registrationRef, indexRef);
		if (state.data()?.['attemptId'] !== attemptId) throw replaced();
		const batch = db.batch();
		batch.set(userRef, { emailAddress }, { merge: true });
		if (registration.exists) batch.update(registrationRef, { emailAddress });
		if (index.exists) batch.update(indexRef, { emailAddress });
		batch.update(stateRef, complete, { lastUpdateTime: state.updateTime! });
		batch.update(receiptRef, complete);
		await batch.commit();
		return true;
	} catch (error) {
		log.error('Email change requires state verification', { uid, mutationId }, error);
		let actual: string | undefined;
		try {
			const [email, receipt] = await Promise.all([readEmail(), receiptRef.get()]);
			actual = email;
			if (receipt.data()?.['status'] === 'complete' && email === emailAddress) return true;
			const code = getErrorCode(error);
			const rejected = email === expectedEmailAddress &&
				(code === 'auth/email-already-exists' || code === 'auth/invalid-email');
			await db.runTransaction(async (tx) => {
				const state = await tx.get(stateRef);
				if (state.data()?.['attemptId'] !== attemptId) return;
				tx.update(stateRef, { leaseExpiresAt: 0, ...(rejected ? { status: 'failed' } : {}) });
			});
		} catch (verificationError) {
			log.error('Unable to verify email change outcome', { uid }, verificationError);
		}
		if (actual === expectedEmailAddress)
			throwMappedAuthHttpsError(error, 'Email change is unfinished. Retry the same address.');
		const message = actual ? emailRecoveryMessage(actual)
			: 'Your email change could not be verified. Retry the same address after two minutes.';
		throw new HttpsError('unavailable', message, recoveryDetails(data, actual));
	}
}
