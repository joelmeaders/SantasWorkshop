import { createHash } from 'node:crypto';
import type { OnSiteRegistrationRequest } from '@santashop/models';
import { HttpsError, type CallableRequest, type FunctionsErrorCode } from 'firebase-functions/v2/https';
import { COLLECTION_SCHEMA } from '../models';
import { isRegistrationComplete } from '../utility/registrations';
import admin from '../firebase-admin';
import { getErrorMessage, getErrorStatus } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { getStatsDocumentId, PROGRAM_YEAR } from '../utility/runtime-config';
import { canCheckInToken } from '../utility/capabilities';
import {
	requireZipCodeValue,
	withCallableValidation,
} from '../utility/callable-validation';
import { aggregateCheckIn, buildCheckIn } from '../utility/checkin-stats';
import {
	requireCanonicalChildren,
	requireMutationId,
} from './registrationMutationSupport';

const log = createFunctionLogger('onSiteRegistration');
const errorCodes: FunctionsErrorCode[] = [
	'cancelled', 'unknown', 'invalid-argument', 'deadline-exceeded', 'not-found', 'already-exists',
	'permission-denied', 'resource-exhausted', 'failed-precondition', 'aborted', 'out-of-range',
	'unimplemented', 'internal', 'unavailable', 'data-loss', 'unauthenticated',
];

export default async function onSiteRegistration(
	request: CallableRequest<OnSiteRegistrationRequest>,
): Promise<number> {
	const { mutationId: inputMutationId, ...record } = request.data;

	if (!canCheckInToken(request.auth?.token)) {
		log.warn('Non-staff attempted an on-site registration', {
			actorUid: request.auth?.uid ?? null,
			targetUid: record.uid ?? null,
		});
		throw new HttpsError(
			'permission-denied',
			'-99',
			'You can only update your own records',
		);
	}

	const mutationId = requireMutationId(inputMutationId);
	if (!request.auth?.uid)
		throw new HttpsError('unauthenticated', 'Sign in again.');
	const db = admin.firestore();
	const receiptRef = db.doc(`users/${request.auth.uid}/onSiteRegistrations/${mutationId}`);

	if (!isRegistrationComplete(record)) {
		log.warn('Attempted on-site registration with incomplete data', {
			uid: record.uid ?? null,
		});
		throw new HttpsError(
			'failed-precondition',
			'Incomplete registration. Cannot continue.',
		);
	}
	record.zipCode = withCallableValidation(() =>
		requireZipCodeValue(record.zipCode),
	);
	const children = requireCanonicalChildren(record.children);
	const canonicalRecord = { ...record, children };
	const fingerprint = createHash('sha256')
		.update(
			JSON.stringify(canonicalRecord, (_key, value: unknown): unknown =>
				value && typeof value === 'object' && !Array.isArray(value)
					? Object.fromEntries(
							Object.entries(value).sort(([a], [b]) =>
								a.localeCompare(b),
							),
						)
					: value,
			),
		)
		.digest('hex');

	const registrationDocRef = db.collection(COLLECTION_SCHEMA.onSiteRegistrations).doc();
	const id = registrationDocRef.id;
	const updatedRegistration = {
		...canonicalRecord,
		uid: id,
		qrcode: 'onsite',
		registrationSubmittedOn: new Date(),
		includedInCounts: false,
		includedInRegistrationStats: false,
		programYear: PROGRAM_YEAR,
	};

	const checkinDocRef = db.doc(`${COLLECTION_SCHEMA.checkins}/${id}`);
	const checkin = buildCheckIn(canonicalRecord, true, 'onsite');
	const statsDocRef = db.doc(`${COLLECTION_SCHEMA.stats}/${getStatsDocumentId('checkin')}`);

	try {
		return await db.runTransaction(async (transaction) => {
			const receipt = await transaction.get(receiptRef);
			if (receipt.exists) {
				const stored = receipt.data()!;
				if (stored['fingerprint'] !== fingerprint)
					throw new HttpsError(
						'already-exists',
						'This submission ID belongs to different family data.',
					);
				return stored['childCount'] as number;
			}
			const statsDocument = await transaction.get(statsDocRef);
			transaction.create(registrationDocRef, updatedRegistration);
			transaction.create(checkinDocRef, checkin);
			transaction.set(statsDocRef, aggregateCheckIn(statsDocument, checkin), { merge: false });
			transaction.create(receiptRef, {
				fingerprint,
				childCount: checkin.stats.children,
				registrationId: id,
				completedOn: new Date(),
			});
			return checkin.stats.children;
		});
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		const status = getErrorStatus(error);
		throw new HttpsError(
			errorCodes.find((code) => code === status) ?? 'internal',
			getErrorMessage(error),
			error,
		);
	}
}
