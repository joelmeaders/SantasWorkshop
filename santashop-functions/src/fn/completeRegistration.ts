import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type DateTimeSlot, type Registration, type User } from '../models';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { getBookingNow } from '../utility/booking-clock';
import { appointmentEmail, searchIndex } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { mutateRegistration, mutationRequest } from './registrationMutation';
import {
	appointmentSelection, requireCanonicalChildren, requireDraftRegistration,
	requireEnabledCurrentSlot, requireReviewedAppointment, requireOpenPreRegistration,
} from './registrationMutationSupport';

const log = createFunctionLogger('completeRegistration');

export default async function completeRegistration(
	request: CallableRequest<{ mutationId: string }>,
): Promise<true> {
	const { uid, mutationId } = mutationRequest(request);
	const db = admin.firestore();
	const relatedRef = db.doc(`${COLLECTION_SCHEMA.users}/${uid}`);
	const emailRef = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).doc();
	const mutation = { uid, mutationId, operation: 'completeRegistration', relatedRef } as const;
	try {
		return await mutateRegistration(mutation, async (context) => {
			const { transaction, ref, registration, related, readParameters } = context;
			const user = related as User | undefined;
			await assertRegistrationReviewAllowed(db, {
				uid, email: registration?.emailAddress, additionalEmail: user?.emailAddress,
			}, transaction);
			if (registration?.registrationSubmittedOn) {
				if (registration.waitingList?.active) transaction.update(ref, { 'waitingList.active': false });
				return new Date();
			}

			const parameters = await readParameters();
			const now = await getBookingNow(db);
			requireOpenPreRegistration(parameters);
			const draft = requireDraftRegistration(registration);
			if (!user?.firstName || !user.lastName || !user.emailAddress || user.zipCode === undefined) {
				throw new HttpsError('failed-precondition', 'Account information is incomplete.');
			}
			const children = requireCanonicalChildren(draft.children);
			const slotId = draft.dateTimeSlot?.id;
			if (!slotId || typeof slotId !== 'string') {
				throw new HttpsError('failed-precondition', 'An appointment is required.');
			}
			const snapshot = await transaction.get(db.doc(`${COLLECTION_SCHEMA.dateTimeSlots}/${slotId}`));
			const slot = requireEnabledCurrentSlot(snapshot.data() as DateTimeSlot | undefined, slotId, now);
			requireReviewedAppointment(draft.dateTimeSlot?.dateTime, slot.dateTime);
			if (!draft.qrcode) throw new HttpsError('failed-precondition', 'Registration confirmation code is unavailable.');
			if (!draft.qrCodeStoragePath) throw new HttpsError('failed-precondition', 'Registration QR image is unavailable.');

			const completed: Registration = {
				...draft,
				...appointmentSelection(draft, slot),
				firstName: user.firstName,
				lastName: user.lastName,
				emailAddress: user.emailAddress.toLowerCase(),
				zipCode: user.zipCode,
				children,
				registrationSubmittedOn: now,
				includedInCounts: false,
				includedInRegistrationStats: false,
				reminderEmailQueuedOn: now,
				reminderEmailSentOn: false,
				reminderEmailFailedOn: false,
				programYear: PROGRAM_YEAR,
			};
			delete completed.cancelledOn;
			delete completed.cancelledByUid;
			delete completed.cancellationLogId;
			const indexRef = db.doc(`${COLLECTION_SCHEMA.registrationSearchIndex}/${uid}`);

			// reconcileAppointmentCounters reconciles capacity after submissions. Never write the shared slot here.
			transaction.set(ref, completed);
			transaction.create(emailRef, appointmentEmail(uid, completed, slot, now, 'registration-completion'));
			transaction.set(indexRef, searchIndex(completed, uid), { merge: true });
			return now;
		});
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		log.error('Failed to complete registration', { uid }, error);
		throw new HttpsError('internal', 'Unable to complete registration.');
	}
}
