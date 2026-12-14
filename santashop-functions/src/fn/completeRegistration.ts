import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { getBookingNow } from '../utility/booking-clock';
import { createMutationPublicParametersReader } from '../utility/public-parameters';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA,
	type DateTimeSlot,
	type Registration,
	type User,
} from '../models';
import { requireAuthenticatedUid } from '../utility/callable-validation';
import { appointmentEmail, searchIndex } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import {
	MUTATION_RECEIPTS_SUBCOLLECTION,
	getStoredMutationResult,
	requireCanonicalChildren,
	requireDraftRegistration,
	requireEnabledCurrentSlot,
	requireReviewedAppointment,
	requireMutationId,
	requireObject,
	requireOnlyKeys,
	requireOpenPreRegistration,
	type MutationReceipt,
} from './registrationMutationSupport';

const log = createFunctionLogger('completeRegistration');

interface CompleteRegistrationData {
	mutationId: string;
}

export default async function completeRegistration(
	request: CallableRequest<CompleteRegistrationData>,
): Promise<true> {
	const uid = requireAuthenticatedUid(request);
	const data = requireObject(request.data);
	requireOnlyKeys(data, ['mutationId']);
	const mutationId = requireMutationId(data['mutationId']);
	const db = admin.firestore();
	const registrationRef = db.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
	const userRef = db.doc(`${COLLECTION_SCHEMA.users}/${uid}`);
	const emailRef = db
		.collection(COLLECTION_SCHEMA.tmpRegistrationEmails)
		.doc();
	const receiptRef = registrationRef
		.collection(MUTATION_RECEIPTS_SUBCOLLECTION)
		.doc(mutationId);

	const readParameters = createMutationPublicParametersReader();
	try {
		await db.runTransaction(async (transaction) => {
			const [registrationSnapshot, userSnapshot, receiptSnapshot] =
				await Promise.all([
					transaction.get(registrationRef),
					transaction.get(userRef),
					transaction.get(receiptRef),
				]);
			const cached = getStoredMutationResult(
				receiptSnapshot.exists
					? (receiptSnapshot.data() as MutationReceipt)
					: undefined,
				'completeRegistration',
			);
			if (cached) return;
			const registrationData = registrationSnapshot.data() as
				Registration | undefined;
			await assertRegistrationReviewAllowed(
				db,
				{
					uid,
					email: registrationData?.emailAddress,
					additionalEmail: (userSnapshot.data() as User | undefined)
						?.emailAddress,
				},
				transaction,
			);
			if (registrationData?.registrationSubmittedOn) {
				if (registrationData.waitingList?.active)
					transaction.update(registrationRef, {
						'waitingList.active': false,
					});
				transaction.create(receiptRef, {
					operation: 'completeRegistration',
					result: true,
					completedOn: new Date(),
				} satisfies MutationReceipt);
				return;
			}
			const parameters = await readParameters();
			const now = await getBookingNow(db);
			requireOpenPreRegistration(parameters);
			const registration = requireDraftRegistration(registrationData);
			const user = userSnapshot.data() as User | undefined;
			if (
				!user?.firstName ||
				!user.lastName ||
				!user.emailAddress ||
				user.zipCode === undefined
			) {
				throw new HttpsError(
					'failed-precondition',
					'Account information is incomplete.',
				);
			}
			const children = requireCanonicalChildren(registration.children);
			const slotId = registration.dateTimeSlot?.id;
			if (!slotId || typeof slotId !== 'string') {
				throw new HttpsError(
					'failed-precondition',
					'An appointment is required.',
				);
			}
			const slotRef = db.doc(
				`${COLLECTION_SCHEMA.dateTimeSlots}/${slotId}`,
			);
			const slotSnapshot = await transaction.get(slotRef);
			const slot = requireEnabledCurrentSlot(
				slotSnapshot.data() as DateTimeSlot | undefined,
				slotId,
				now,
			);
			requireReviewedAppointment(
				registration.dateTimeSlot?.dateTime,
				slot.dateTime,
			);
			if (!registration.qrcode) {
				throw new HttpsError(
					'failed-precondition',
					'Registration confirmation code is unavailable.',
				);
			}
			if (!registration.qrCodeStoragePath) {
				throw new HttpsError(
					'failed-precondition',
					'Registration QR image is unavailable.',
				);
			}

			const submittedOn = now;
			const completedRegistration: Registration = {
				...registration,
				firstName: user.firstName,
				lastName: user.lastName,
				emailAddress: user.emailAddress.toLowerCase(),
				zipCode: user.zipCode,
				children,
				dateTimeSlot: { id: slot.id, dateTime: slot.dateTime },
				registrationSubmittedOn: submittedOn,
				includedInCounts: false,
				includedInRegistrationStats: false,
				reminderEmailQueuedOn: submittedOn,
				reminderEmailSentOn: false,
				reminderEmailFailedOn: false,
				programYear: PROGRAM_YEAR,
				...(registration.waitingList?.active
					? {
							waitingList: {
								...registration.waitingList,
								active: false,
							},
						}
					: {}),
			};
			delete completedRegistration.cancelledOn;
			delete completedRegistration.cancelledByUid;
			delete completedRegistration.cancellationLogId;
			const indexRef = db.doc(
				`${COLLECTION_SCHEMA.registrationSearchIndex}/${uid}`,
			);
			const emailRecord = appointmentEmail(uid, completedRegistration, slot, submittedOn, 'registration-completion');
			const indexRecord = searchIndex(completedRegistration, uid);

			// This transaction deliberately never writes the shared slot document.
			// reconcileAppointmentCounters reconciles capacity after submissions.
			transaction.set(registrationRef, completedRegistration);
			transaction.create(emailRef, emailRecord);
			transaction.set(indexRef, indexRecord, { merge: true });
			transaction.create(receiptRef, {
				operation: 'completeRegistration',
				result: true,
				completedOn: submittedOn,
			} satisfies MutationReceipt);
		});
		return true;
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		log.error('Failed to complete registration', { uid }, error);
		throw new HttpsError('internal', 'Unable to complete registration.');
	}
}
