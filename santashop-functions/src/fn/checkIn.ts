import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { COLLECTION_SCHEMA, type CheckInRequest, type Registration } from '../models';
import { isPartialRegistrationComplete } from '../utility/registrations';
import admin from '../firebase-admin';
import { getErrorCode, getErrorMessage } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { canCheckInToken } from '../utility/capabilities';
import { recordCheckInCreateConflictAttempt, recordCheckInRaceAttempt } from '../utility/registration-scan';
import { aggregateCheckIn, buildCheckIn } from '../utility/checkin-stats';
import { getStatsDocumentId, PROGRAM_YEAR } from '../utility/runtime-config';
import { requireCanonicalChildren } from './registrationMutationSupport';
import { assertShopperCanCheckIn, assertRegistrationNotReviewCanceled } from '../utility/checkin-review-status';

const duplicate = (details: unknown): HttpsError =>
	new HttpsError('already-exists', 'Registration was already checked in.', details);

export default function checkIn(request: CallableRequest<CheckInRequest>): Promise<number> {
	return checkInRegistration(request, 'scan');
}

export async function checkInRegistration(
	request: CallableRequest<CheckInRequest>,
	mode: 'scan' | 'edit',
): Promise<number> {
	const editing = mode === 'edit';
	const log = createFunctionLogger(editing ? 'checkInWithEdit' : 'checkIn');
	const record = request.data?.registration ?? {};
	const inputMethod = request.data?.inputMethod;
	const actorUid = request.auth?.uid;

	if (!canCheckInToken(request.auth?.token)) {
		log.warn(editing
			? 'Non-admin attempted to check in with edits'
			: 'Non-admin attempted to check in a registration',
		{ actorUid: actorUid ?? null, targetUid: record.uid ?? null });
		throw new HttpsError('permission-denied', '-99', 'You can only update your own records');
	}
	if (inputMethod !== 'camera' && inputMethod !== 'manual') {
		throw new HttpsError('invalid-argument', 'Scan input method is invalid.');
	}
	if (!isPartialRegistrationComplete(record)) {
		log.warn(editing
			? 'Attempted to check in edited incomplete registration'
			: 'Attempted to check in an incomplete registration',
		{ uid: record.uid ?? null });
		throw new HttpsError('failed-precondition', '-11', 'Incomplete registration. Cannot continue.');
	}

	const db = admin.firestore();
	const { uid } = record;
	const source = db.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
	const checkInRef = db.doc(`${COLLECTION_SCHEMA.checkins}/${uid}`);
	const statsRef = db.doc(`${COLLECTION_SCHEMA.stats}/${getStatsDocumentId('checkin')}`);
	const edit = editing ? {
		uid,
		children: requireCanonicalChildren(record.children),
		registrationSubmittedOn: new Date(),
		includedInRegistrationStats: false,
		programYear: PROGRAM_YEAR,
	} satisfies Partial<Registration> : undefined;
	const editedCheckIn = edit && buildCheckIn({ ...record, children: edit.children }, true);

	try {
		const result = await db.runTransaction(async (transaction) => {
			const [snapshot, existing, stats] = await transaction.getAll(source, checkInRef, statsRef);
			if (!snapshot.exists) throw new HttpsError('not-found', 'Registration was not found.');
			const stored = { uid: snapshot.id, ...snapshot.data() } as Registration;
			await assertRegistrationNotReviewCanceled(db, stored, transaction);
			if (stored.qrcode !== record.qrcode || !stored.registrationSubmittedOn || stored.cancelledOn) {
				throw new HttpsError('failed-precondition', 'Registration is no longer eligible for check-in.');
			}
			await assertShopperCanCheckIn(db, source.id, transaction);
			if (existing.exists) return { duplicate: stored, count: editedCheckIn?.stats.children ?? 0 };

			// A plain scan must never accept children or counts sent by the scanner.
			const checkin = editedCheckIn ?? buildCheckIn({
				...stored, children: requireCanonicalChildren(stored.children),
			}, false);
			if (edit) transaction.create(db.doc(`${COLLECTION_SCHEMA.editedRegistrations}/${uid}`), edit);
			transaction.create(checkInRef, checkin);
			transaction.set(source, { hasCheckedIn: true }, { merge: true });
			transaction.set(statsRef, aggregateCheckIn(stats, checkin), { merge: false });
			return { count: checkin.stats.children };
		});
		if (result.duplicate && actorUid) {
			throw duplicate(await recordCheckInRaceAttempt(result.duplicate, actorUid, inputMethod));
		}
		return result.count;
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		const conflict = getErrorCode(error) === '6';
		if (conflict && uid && actorUid) {
			const blocked = await recordCheckInCreateConflictAttempt(uid, actorUid, inputMethod);
			if (blocked) throw duplicate(blocked);
		}
		throw new HttpsError(conflict ? 'already-exists' : 'internal', getErrorMessage(error), error);
	}
}
