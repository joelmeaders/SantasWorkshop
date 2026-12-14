import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type DateTimeSlot } from '../models';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { getBookingNow } from '../utility/booking-clock';
import { isAdminToken } from '../utility/capabilities';
import { appointmentEmail } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';
import { mutateRegistration, mutationRequest, registrationTarget } from './registrationMutation';
import { requireEnabledCurrentSlot, requireReviewedAppointment, requireSlotId } from './registrationMutationSupport';

const log = createFunctionLogger('changeRegistrationDateTime');

interface ChangeRegistrationData {
	mutationId: string;
	slotId: string;
	reviewedDateTime?: string;
	registrationUid?: string;
}

export default async function changeRegistrationDateTime(
	request: CallableRequest<ChangeRegistrationData>,
): Promise<true> {
	const { uid: actorUid, data, mutationId } = mutationRequest(request, 'slotId', 'registrationUid', 'reviewedDateTime');
	const isAdmin = isAdminToken(request.auth?.token);
	const uid = registrationTarget(actorUid, data['registrationUid'], isAdmin, 'change');
	const slotId = requireSlotId(data['slotId']);
	const db = admin.firestore();
	const relatedRef = db.doc(`${COLLECTION_SCHEMA.dateTimeSlots}/${slotId}`);
	const emailRef = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).doc();
	const mutation = { uid, mutationId, operation: 'changeRegistrationDateTime', relatedRef } as const;
	try {
		return await mutateRegistration(mutation, async (context) => {
			const { transaction, ref, registration, related, readParameters } = context;
			if (!registration) throw new HttpsError('not-found', `Registration not found for ${uid}.`);
			await assertRegistrationReviewAllowed(db, { uid, email: registration.emailAddress }, transaction);
			if (!registration.registrationSubmittedOn) {
				throw new HttpsError('failed-precondition', 'Registration is not submitted.');
			}
			if (!registration.qrCodeStoragePath) {
				throw new HttpsError('failed-precondition', 'Registration QR image is unavailable.');
			}
			if (registration.hasCheckedIn) {
				throw new HttpsError('failed-precondition', 'Cannot change registration after check-in.');
			}

			const parameters = await readParameters();
			const now = await getBookingNow(db);
			if (!parameters?.admin?.allowChangeRegistration) {
				throw new HttpsError('failed-precondition', 'Registration changes are currently unavailable.');
			}

			// Choosing the same slot again needs only a receipt, with no new email.
			if (registration.dateTimeSlot?.id === slotId) return new Date();
			const slot = requireEnabledCurrentSlot(related as DateTimeSlot | undefined, slotId, now, !isAdmin);
			if (data['reviewedDateTime'] !== undefined) {
				requireReviewedAppointment(data['reviewedDateTime'], slot.dateTime);
			}

			// Capacity remains eventually consistent. Never update a slot counter here.
			const queuedOn = new Date();
			transaction.set(ref, {
				previousDateTimeSlot: registration.dateTimeSlot,
				dateTimeSlot: { id: slot.id, dateTime: slot.dateTime },
				includedInCounts: false,
				reminderEmailQueuedOn: queuedOn,
				reminderEmailSentOn: false,
				reminderEmailFailedOn: false,
			}, { merge: true });
			transaction.create(emailRef, appointmentEmail(uid, registration, slot, queuedOn, 'date-time-change'));
			return queuedOn;
		});
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		log.error('Failed to change registration date/time slot', { uid, actorUid, slotId }, error);
		throw new HttpsError('internal', 'Unable to change registration appointment.');
	}
}
