import type { CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type DateTimeSlot } from '../models';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { getBookingNow } from '../utility/booking-clock';
import { mutateRegistration, mutationRequest } from './registrationMutation';
import {
	appointmentSelection, requireCanonicalChildren, requireDraftRegistration, requireEnabledCurrentSlot,
	requireOpenPreRegistration, requireReviewedAppointment, requireSlotId,
} from './registrationMutationSupport';

interface SetDraftAppointmentData {
	mutationId: string;
	slotId: string;
	reviewedDateTime?: string;
}

export default async function setDraftAppointment(
	request: CallableRequest<SetDraftAppointmentData>,
): Promise<true> {
	const { uid, data, mutationId } = mutationRequest(request, 'slotId', 'reviewedDateTime');
	const slotId = requireSlotId(data['slotId']);
	const db = admin.firestore();
	const relatedRef = db.doc(`${COLLECTION_SCHEMA.dateTimeSlots}/${slotId}`);
	return mutateRegistration({ uid, mutationId, operation: 'setDraftAppointment', relatedRef }, async (context) => {
		const { transaction, ref, registration, related, readParameters } = context;
		await assertRegistrationReviewAllowed(db, { uid, email: registration?.emailAddress }, transaction);
		const parameters = await readParameters();
		const now = await getBookingNow(db);
		requireOpenPreRegistration(parameters);
		const draft = requireDraftRegistration(registration);
		requireCanonicalChildren(draft.children);
		const slot = requireEnabledCurrentSlot(related as DateTimeSlot | undefined, slotId, now);
		if (data['reviewedDateTime'] !== undefined) {
			requireReviewedAppointment(data['reviewedDateTime'], slot.dateTime);
		}
		transaction.set(ref, appointmentSelection(draft, slot), { merge: true });
		return new Date();
	});
}
