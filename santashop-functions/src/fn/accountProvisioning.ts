import { createHash, randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import type { Registration, User } from '../models';
import { readDateTime } from '../utility/date-time-format';
import { getErrorCode } from '../utility/errors';
import { generateId } from '../utility/id-generation';
import { createQrCodeStoragePath, ensureSignupQrCode } from '../utility/qrcodes';
import { hasOriginalCode, registrationContact } from '../utility/registration-documents';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { signupRecovery } from './signupRecovery';

// A crashed attempt must outlive the 60-second callable before another takes over.
const SETUP_LEASE_MS = 120_000;
const released = { leaseUntil: false, leaseToken: false } as const;

interface SignupIntent {
	fingerprint: string;
	user: User;
	registration: Registration;
	startedOn: Date;
	attemptCount: number;
	leaseUntil?: Date | false;
	leaseToken?: string | false;
	completedOn?: Date;
}

const digest = (value: string): string => createHash('sha256').update(value).digest('hex');

function signupRecords(uid: string): {
	db: admin.firestore.Firestore;
	userRef: admin.firestore.DocumentReference;
	intentRef: admin.firestore.DocumentReference;
	registrationRef: admin.firestore.DocumentReference;
} {
	const db = admin.firestore();
	return {
		db, userRef: db.doc(`users/${uid}`), intentRef: db.doc(`users/${uid}/provisioning/signup`),
		registrationRef: db.doc(`registrations/${uid}`),
	};
}

export async function prepareAccountProvisioning(
	mutationId: string, profile: Omit<User, 'acceptedTermsOfService' | 'acceptedPrivacyPolicy'>,
): Promise<string> {
	const uid = 'signup_' + digest(mutationId);
	const fingerprint = digest(JSON.stringify(profile));
	const { db, userRef, intentRef } = signupRecords(uid);
	const startedOn = new Date();
	await db.runTransaction(async (tx) => {
		const [intent, existing] = await tx.getAll(intentRef, userRef);
		if (intent.exists) {
			if (intent.data()?.['fingerprint'] !== fingerprint)
				throw new HttpsError('already-exists', 'This signup request belongs to different account details.');
			return;
		}
		if (existing.exists) throw new HttpsError('already-exists', 'Account setup requires support.');
		const user = { ...profile, acceptedTermsOfService: startedOn, acceptedPrivacyPolicy: startedOn };
		const registration: Registration = {
			uid, ...registrationContact(user), qrcode: generateId(8),
			qrCodeStoragePath: createQrCodeStoragePath(uid), programYear: PROGRAM_YEAR, qrCodeGeneratedOn: false,
		};
		tx.create(userRef, user);
		tx.create(intentRef, { fingerprint, user, registration, startedOn, attemptCount: 0 } satisfies SignupIntent);
	});
	return uid;
}

function requireRecoverable(saved: SignupIntent, now: number): void {
	const age = now - (readDateTime(saved.startedOn)?.getTime() ?? Number.NaN);
	const hasLease = saved.leaseUntil !== false && saved.leaseUntil !== undefined;
	const leaseRemaining = hasLease ? (readDateTime(saved.leaseUntil)?.getTime() ?? Number.NaN) - now : 0;
	if (!Number.isSafeInteger(saved.attemptCount) || !Number.isSafeInteger(age) || !Number.isSafeInteger(leaseRemaining))
		throw new HttpsError('failed-precondition', 'Account setup data is invalid. Contact support. Your account was preserved.');

	const recovery = signupRecovery(saved.attemptCount, age, leaseRemaining);
	if (recovery === 'expired')
		throw new HttpsError('failed-precondition',
			'Account setup reached its recovery limit. Contact support. Your account was preserved.');
	if (recovery === 'reserved')
		throw new HttpsError('unavailable', 'Account setup is still reserved. Retry in two minutes.');
}

export async function finalizeAccountProvisioning(uid: string): Promise<void> {
	const { db, userRef, intentRef, registrationRef } = signupRecords(uid);
	await admin.auth().getUser(uid);
	const token = randomUUID();
	const original = await db.runTransaction(async (tx) => {
		const [intent, user, registration] = await tx.getAll(intentRef, userRef, registrationRef);
		const saved = intent.data() as SignupIntent | undefined;
		if (!saved) {
			if (registration.data()?.['qrCodeGeneratedOn']) return undefined;
			throw new HttpsError('failed-precondition',
				'This older incomplete account needs support. Your account was preserved.');
		}
		if (saved.completedOn) return undefined;
		const now = Date.now();
		requireRecoverable(saved, now);
		if (registration.exists && !hasOriginalCode(registration, saved.registration))
			throw new HttpsError('failed-precondition', 'Registration details changed. Contact support to finish setup.');

		// Recovery may rebuild missing records but must keep any later family or profile edits.
		const profile = (user.data() as User | undefined) ?? saved.user;
		await assertRegistrationReviewAllowed(db, { uid, email: profile.emailAddress ?? saved.user.emailAddress }, tx);
		if (!user.exists) tx.create(userRef, saved.user);
		if (!registration.exists) tx.create(registrationRef, { ...saved.registration, ...registrationContact(profile) });
		tx.update(intentRef, {
			attemptCount: saved.attemptCount + 1, leaseToken: token, leaseUntil: new Date(now + SETUP_LEASE_MS),
		});
		return saved.registration;
	});
	if (!original) return;
	try {
		await ensureSignupQrCode(uid, original.qrCodeStoragePath, original.qrcode!);
		await db.runTransaction(async (tx) => {
			const [current, registration] = await tx.getAll(intentRef, registrationRef);
			if (current.data()?.['leaseToken'] !== token)
				throw new HttpsError('aborted', 'A newer setup attempt owns this account.');
			if (!hasOriginalCode(registration, original))
				throw new HttpsError('failed-precondition', 'Registration changed during setup. Contact support.');
			tx.update(registrationRef, { qrCodeGeneratedOn: new Date(), qrCodeGenerationFailedOn: false });
			tx.update(intentRef, { ...released, completedOn: new Date() });
		});
	} catch (error) {
		// A successful commit can lose its acknowledgement. Check ownership and completion together.
		const complete = await db.runTransaction(async (tx) => {
			const current = (await tx.get(intentRef)).data();
			if (current?.['completedOn']) return true;
			if (current?.['leaseToken'] === token)
				tx.update(intentRef, { ...released, lastFailureCode: getErrorCode(error) ?? 'setup-interrupted' });
			return false;
		});
		if (!complete) throw new HttpsError('unavailable',
			'Account setup is incomplete. Sign in and retry setup. Your account was preserved.');
	}
}
