import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type ChangeAppointmentRequest, type DateTimeSlot } from '../models';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { getBookingNow } from '../utility/booking-clock';
import { isAdminToken } from '../utility/capabilities';
import { readDateTime } from '../utility/date-time-format';
import { deliveryTimestamps } from '../utility/registration-delivery';
import { appointmentEmail } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';
import { mutateRegistration, mutationRequest, registrationTarget } from './registrationMutation';
import { requireEnabledCurrentSlot, requireReviewedAppointment, requireSlotId } from './registrationMutationSupport';

const log = createFunctionLogger('changeRegistrationDateTime');

export default async function changeRegistrationDateTime(
	request: CallableRequest<ChangeAppointmentRequest>,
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

			// Older clients send just an ID. A reviewed time can move under that same ID.
			const reviewed = data['reviewedDateTime'];
			const current = registration.dateTimeSlot;
			if (current?.id === slotId) {
				if (reviewed === undefined) return new Date();
				const selected = requireReviewedAppointment(reviewed, related?.['dateTime']);
				if (selected.getTime() === readDateTime(current.dateTime)?.getTime()) return new Date();
			}
			const slot = requireEnabledCurrentSlot(related as DateTimeSlot | undefined, slotId, now, !isAdmin, reviewed);
			// Capacity remains eventually consistent. Never update a slot counter here.
			const queuedOn = new Date();
			transaction.set(ref, {
				previousDateTimeSlot: current,
				dateTimeSlot: { id: slot.id, dateTime: slot.dateTime },
				includedInCounts: false,
				...deliveryTimestamps('reminderEmail', queuedOn),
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
