import { createHash } from 'node:crypto';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type Registration, type ResendRegistrationEmailRequest } from '../models';
import { requireAuthenticatedUid, requireDocumentId } from '../utility/callable-validation';
import { isAdminToken } from '../utility/capabilities';
import { createFunctionLogger } from '../utility/observability';
import {
	EMAIL_EVENT_MAX_AGE_MS, clearedReview, deliveryPrefix, deliveryTimestamps, isCancellation,
	hasProviderAcceptance, legacyRegistrationSentOn, pendingProvider, recoveryMismatch, type EmailJob,
} from '../utility/registration-delivery';
import { appointmentEmail, queuedDelivery, qrReady } from '../utility/registration-documents';
import { isRegistrationComplete } from '../utility/registrations';

const log = createFunctionLogger('callableResendRegistrationEmail');

function requireRecovery(
	job: EmailJob, record: Registration | undefined, createdOn: number, acknowledged: boolean,
): void {
	if (job.recoveryOfQueueId) {
		throw new HttpsError('failed-precondition', 'This email already used its recovery allowance. Contact support.');
	}
	if (hasProviderAcceptance(job) || legacyRegistrationSentOn(job, record) ||
		['sent', 'simulated', 'suppressed', 'superseded'].includes(job.deliveryState ?? '')) {
		throw new HttpsError('failed-precondition', 'This email cannot be resent through recovery.');
	}
	if (job.deliveryState !== 'failed' && Date.now() - createdOn < EMAIL_EVENT_MAX_AGE_MS) {
		throw new HttpsError('failed-precondition', 'This email is still pending.');
	}
	if ((job.deliveryRequiresReviewOn || job.deliveryState === 'sending') && !acknowledged) {
		throw new HttpsError('failed-precondition',
			'Delivery is uncertain. Review it and explicitly acknowledge the possible duplicate before recovery.');
	}
	const mismatch = recoveryMismatch(job, record);
	if (mismatch) throw new HttpsError('failed-precondition', mismatch);
	if (!isCancellation(job) && record) ensureQrReady(record);
}

function ensureQrReady(record: Registration): void {
	if (!qrReady(record)) {
		throw new HttpsError('failed-precondition', 'Registration QR code is not ready for email delivery');
	}
}

export default async function callableResendRegistrationEmail(
	request: CallableRequest<ResendRegistrationEmailRequest>,
): Promise<boolean> {
	const uid = requireAuthenticatedUid(request);
	const data = request.data;
	const recoveryId = data?.recoverQueueId === undefined ? undefined
		: requireDocumentId(data.recoverQueueId, 'Email queue ID is invalid.');
	const staff = isAdminToken(request.auth?.token);
	if (data?.customerId) {
		if (!staff && data.customerId !== uid) {
			log.warn('Unauthorized registration email resend attempt', { actorUid: uid, targetUid: data.customerId });
			throw new HttpsError('permission-denied', '-99', 'You can only update your own records');
		}
	} else if (!recoveryId || !staff) {
		throw new HttpsError('permission-denied', 'Only staff can resolve a customer from an email queue ID.');
	}

	const db = admin.firestore();
	const queue = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails);
	const originalRef = recoveryId ? queue.doc(recoveryId) : undefined;
	// Replaying a recovery must address the same replacement, including after a lost response.
	const emailRef = recoveryId ? queue.doc('recovery_' + createHash('sha256').update(recoveryId).digest('hex')) : queue.doc();

	await db.runTransaction(async (transaction) => {
		const original = originalRef && await transaction.get(originalRef);
		const job = original?.data() as EmailJob | undefined;
		const customerId = data.customerId ?? job?.registrationUid ?? original?.id;
		if (typeof customerId !== 'string' || !customerId || customerId.includes('/')) {
			throw new HttpsError('not-found', 'Email job not found.');
		}
		const ref = db.doc(`${COLLECTION_SCHEMA.registrations}/${customerId}`);
		const record = (await transaction.get(ref)).data() as Registration | undefined;
		if (original && originalRef) {
			if (!job || (job.registrationUid ?? original.id) !== customerId) {
				throw new HttpsError('not-found', 'Email job not found for this customer.');
			}
			if (job.recoveryQueueId || (await transaction.get(emailRef)).exists) return;
			requireRecovery(job, record, original.createTime!.toMillis(), data.acknowledgeUncertainDelivery === true);

			const requestedOn = new Date();
			transaction.create(emailRef, {
				...job, registrationUid: customerId, recoveryOfQueueId: original.id, ...queuedDelivery(requestedOn),
				deliveryAttemptCount: 0, ...pendingProvider, ...clearedReview,
			});
			transaction.update(originalRef, {
				recoveryQueueId: emailRef.id, deliveryState: 'superseded', deliveryCompletedOn: requestedOn,
				deliveryRequiresReviewReason: 'Replaced by targeted recovery.',
			});
			if (!isCancellation(job)) transaction.update(ref, deliveryTimestamps(deliveryPrefix(job), requestedOn));
			return;
		}

		if (!record) throw new HttpsError('not-found', 'Registration not found');
		if (!isRegistrationComplete(record)) {
			log.warn('Attempted to resend email for incomplete registration', { uid: record.uid ?? null });
			throw new HttpsError('failed-precondition', '-10', 'Incomplete registration. Cannot continue.');
		}
		ensureQrReady(record);
		const dateTime = record.dateTimeSlot?.dateTime;
		if (!dateTime) throw new HttpsError('failed-precondition', 'Missing registration date/time slot');
		const slot = { id: record.dateTimeSlot?.id ?? '', dateTime };
		const queuedOn = new Date();
		transaction.create(emailRef, appointmentEmail(customerId, record, slot, queuedOn, 'manual-resend'));
		transaction.set(ref, deliveryTimestamps('reminderEmail', queuedOn), { merge: true });
	});
	return true;
}
