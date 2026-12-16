import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA } from '../models';
import { isAdminToken } from '../utility/capabilities';
import { formatRegistrationDateTime } from '../utility/date-time-format';
import { cancellationDocuments, queuedDelivery } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';
import { mutateRegistration, mutationRequest, registrationTarget } from './registrationMutation';

const log = createFunctionLogger('undoRegistration');

export default async function undoRegistration(
	request: CallableRequest<{ mutationId: string; uid?: string }>,
): Promise<true> {
	const { uid: actorUid, data, mutationId } = mutationRequest(request, 'uid');
	const uid = registrationTarget(actorUid, data['uid'], isAdminToken(request.auth?.token), 'cancel');
	const db = admin.firestore();
	const indexRef = db.doc(`${COLLECTION_SCHEMA.registrationSearchIndex}/${uid}`);
	try {
		return await mutateRegistration({ uid, mutationId, operation: 'undoRegistration' }, async (context) => {
			const { transaction, ref, registration, readParameters } = context;
			if (!registration) throw new HttpsError('not-found', `Registration not found for ${uid}.`);
			if (registration.cancelledOn) {
				const id = registration.cancellationLogId;
				const previous = id && await transaction.get(db.doc(`${COLLECTION_SCHEMA.cancellations}/${id}`));
				if (!previous || !previous.data()) {
					throw new HttpsError('internal', 'Cancellation record is unavailable.');
				}
				return new Date();
			}

			const parameters = await readParameters();
			if (!parameters?.admin?.allowCancelRegistration) {
				throw new HttpsError('failed-precondition', 'Registration cancellation is currently unavailable.');
			}
			if (!registration.registrationSubmittedOn) {
				throw new HttpsError('failed-precondition', 'Only submitted registrations can be cancelled.');
			}
			if (registration.hasCheckedIn) {
				throw new HttpsError('failed-precondition', 'Checked-in registrations cannot be cancelled.');
			}
			const { qrcode, qrCodeStoragePath, dateTimeSlot: previousDateTimeSlot } = registration;
			if (!qrcode || !qrCodeStoragePath) {
				throw new HttpsError('failed-precondition', 'Registration QR details are unavailable.');
			}

			const draft = { ...registration };
			delete draft.dateTimeSlot;
			delete draft.registrationSubmittedOn;
			delete draft.previousDateTimeSlot;
			const cancelledOn = new Date();
			const cancellationRef = db.collection(COLLECTION_SCHEMA.cancellations).doc();
			const { log: cancellation, changes } = cancellationDocuments(
				cancellationRef.id, uid, actorUid, cancelledOn, { qrcode, qrCodeStoragePath, previousDateTimeSlot },
			);
			transaction.set(cancellationRef, cancellation);
			if (registration.emailAddress && registration.firstName) {
				const emailRef = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).doc();
				const appointmentDateTime = previousDateTimeSlot?.dateTime;
				transaction.create(emailRef, {
					registrationUid: uid,
					cancellationLogId: cancellationRef.id,
					code: qrcode,
					email: registration.emailAddress,
					name: registration.firstName,
					formattedDateTime: appointmentDateTime
						? formatRegistrationDateTime(appointmentDateTime) : 'your previous appointment',
					...queuedDelivery(cancelledOn),
					queueSource: 'registration-cancellation',
					templateKey: 'registration-cancellation',
					...(appointmentDateTime ? { appointmentDateTime } : {}),
				});
			}
			transaction.delete(indexRef);
			transaction.set(ref, { ...draft, ...changes });
			return cancelledOn;
		});
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		log.error('Failed to cancel registration', { uid, actorUid }, error);
		throw new HttpsError('internal', 'Unable to cancel registration.');
	}
}
