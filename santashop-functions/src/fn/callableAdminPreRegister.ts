import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { COLLECTION_SCHEMA, appointmentReviewRequired, type User, type Registration } from '../models';
import admin from '../firebase-admin';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { normalizeEmailLanguage } from '../utility/email-templates';
import { generateId } from '../utility/id-generation';
import { createQrCodeStoragePath, deleteQrCode, generateQrCode } from '../utility/qrcodes';
import { readDateTime } from '../utility/date-time-format';
import { serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { isAdminToken } from '../utility/capabilities';
import { requireZipCodeValue, withCallableValidation } from '../utility/callable-validation';
import { createManagedUser } from '../utility/managed-user';
import { appointmentEmail, hasOriginalCode, searchIndex } from '../utility/registration-documents';
import { requireCanonicalChildren, requireReviewedAppointment, requireSlotId } from './registrationMutationSupport';

const log = createFunctionLogger('callableAdminPreRegister');

export default async function callableAdminPreRegister(
	request: CallableRequest<Registration>,
): Promise<string> {
	const record = request.data;
	const preferredLanguage = withCallableValidation(() => normalizeEmailLanguage(record.preferredLanguage));
	const emailAddress = record.emailAddress?.toLowerCase();
	const { firstName, lastName, dateTimeSlot } = record;
	if (!isAdminToken(request.auth?.token)) {
		log.warn('Non-admin attempted to create a registration', {
			actorUid: request.auth?.uid ?? null, targetEmailAddress: record.emailAddress ?? null,
		});
		throw new HttpsError('permission-denied', '-99', 'You can only update your own records');
	}
	if (!emailAddress || !firstName || !lastName || !record.zipCode) {
		throw new HttpsError('invalid-argument', 'Missing required registration account fields');
	}
	const zipCode = withCallableValidation(() => requireZipCodeValue(record.zipCode));
	const contact = { firstName, lastName, emailAddress, zipCode };
	const children = requireCanonicalChildren(record.children);
	const db = admin.firestore();
	await assertRegistrationReviewAllowed(db, { email: emailAddress });
	const id = requireSlotId(dateTimeSlot?.id);
	const uid = await createManagedUser(
		{ email: emailAddress, password: generateId(12), displayName: `${firstName} ${lastName}` },
		log, 'pre-registration',
	);
	const emailRef = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).doc();
	const userRef = db.doc(`${COLLECTION_SCHEMA.users}/${uid}`);
	const registrationRef = db.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
	const indexRef = db.doc(`${COLLECTION_SCHEMA.registrationSearchIndex}/${uid}`);

	const qrcode = generateId(8);
	const qrCodeStoragePath = createQrCodeStoragePath(uid);
	const ticket = { qrcode, qrCodeStoragePath };
	let uploaded = false;
	try {
		await generateQrCode(qrCodeStoragePath, qrcode);
		uploaded = true;
		await db.runTransaction(async (tx) => {
			const snapshot = await tx.get(db.doc(`${COLLECTION_SCHEMA.dateTimeSlots}/${id}`));
			const dateTime = readDateTime(snapshot.data()?.['dateTime']);
			if (!dateTime)
				throw new HttpsError('not-found', 'The selected appointment no longer exists.', appointmentReviewRequired);
			// Staff can overbook, but an edited time needs a fresh review.
			requireReviewedAppointment(dateTimeSlot?.dateTime, dateTime);
			await assertRegistrationReviewAllowed(db, { uid, email: emailAddress }, tx);
			const now = new Date();
			const slot = { id, dateTime };
			const registration: Registration = {
				uid, ...contact, children, ...ticket, dateTimeSlot: slot,
				registrationSubmittedOn: now, programYear: PROGRAM_YEAR,
				includedInCounts: false, includedInRegistrationStats: false,
				qrCodeGeneratedOn: now, qrCodeGenerationFailedOn: false,
				reminderEmailQueuedOn: now, reminderEmailFailedOn: false,
			};
			tx.create(userRef, {
				...contact, preferredLanguage,
				acceptedTermsOfService: new Date(0), acceptedPrivacyPolicy: new Date(0),
				newsletter: record.newsletter ?? false,
				...(record.referredBy ? { referredBy: record.referredBy } : {}),
			} satisfies User);
			tx.create(registrationRef, registration);
			tx.set(indexRef, searchIndex(registration, uid), { merge: true });
			tx.create(emailRef, appointmentEmail(uid, registration, slot, now, 'admin-preregistration'));
		});
	} catch (error) {
		// A lost commit acknowledgement must not remove a family's account or ticket.
		if (uploaded) {
			const saved = await registrationRef.get();
			if (hasOriginalCode(saved, ticket)) return uid;
			if (saved.exists) throw new HttpsError('aborted', 'Registration changed during setup. Contact support.');
		}
		await deleteQrCode(qrCodeStoragePath).catch((cause) => log.error('Unable to remove unused ticket', { uid }, cause));
		await admin.auth().deleteUser(uid);
		if (error instanceof HttpsError) throw error;
		log.error('Failed to finalize admin pre-registration resources', { uid }, error);
		throw new HttpsError('internal', 'Unable to finalize pre-registration setup', serializeError(error));
	}
	return uid;
}
