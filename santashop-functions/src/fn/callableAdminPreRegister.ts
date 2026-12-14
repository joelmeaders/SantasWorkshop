import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { Timestamp } from 'firebase-admin/firestore';
import { COLLECTION_SCHEMA, type User, type Registration } from '../models';
import admin from '../firebase-admin';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { normalizeEmailLanguage } from '../utility/email-templates';
import { generateId } from '../utility/id-generation';
import { createQrCodeStoragePath, deleteQrCode, generateQrCode } from '../utility/qrcodes';
import { normalizeDateTime } from '../utility/date-time-format';
import { serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { isAdminToken } from '../utility/capabilities';
import { requireZipCodeValue, withCallableValidation } from '../utility/callable-validation';
import { createManagedUser } from '../utility/managed-user';
import { appointmentEmail, searchIndex } from '../utility/registration-documents';
import { requireCanonicalChildren } from './registrationMutationSupport';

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
	const uid = await createManagedUser(
		{ email: emailAddress, password: generateId(12), displayName: `${firstName} ${lastName}` },
		log, 'pre-registration',
	);
	const emailRef = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).doc();
	const userRef = db.doc(`${COLLECTION_SCHEMA.users}/${uid}`);
	const registrationRef = db.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
	const indexRef = db.doc(`${COLLECTION_SCHEMA.registrationSearchIndex}/${uid}`);

	let registration: Registration & { qrcode: string; dateTimeSlot: { id?: string; dateTime: Date } };
	try {
		const batch = db.batch();
		batch.create(userRef, {
			...contact, preferredLanguage,
			acceptedTermsOfService: new Date(0),
			acceptedPrivacyPolicy: new Date(0),
			newsletter: record.newsletter ?? false,
			...(record.referredBy ? { referredBy: record.referredBy } : {}),
		} satisfies User);

		const qrcode = generateId(8);
		const qrCodeStoragePath = createQrCodeStoragePath(uid);
		const id = dateTimeSlot?.id;
		const slot = await db.doc(`${COLLECTION_SCHEMA.dateTimeSlots}/${id}`).get();
		const dateTime = slot.data()?.['dateTime'] as Timestamp | undefined;
		if (!dateTime) throw new HttpsError('not-found', `Date/time slot ${id ?? 'unknown'} not found`);
		registration = {
			uid, ...contact, children, qrcode, qrCodeStoragePath,
			dateTimeSlot: { id, dateTime: normalizeDateTime(dateTime) },
			registrationSubmittedOn: new Date(),
			includedInCounts: false,
			includedInRegistrationStats: false,
			programYear: PROGRAM_YEAR,
			qrCodeGeneratedOn: false,
		};
		batch.create(registrationRef, registration);
		batch.set(indexRef, searchIndex(registration, uid), { merge: true });
		await batch.commit();
	} catch (error) {
		await admin.auth().deleteUser(uid);
		if (error instanceof HttpsError) throw new HttpsError(error.code, error.message);
		throw new HttpsError('internal', 'Failed to create registration after account creation');
	}

	const { qrcode, qrCodeStoragePath } = registration;
	try {
		await generateQrCode(qrCodeStoragePath, qrcode);
		const finalizedOn = new Date();
		await registrationRef.set({
			qrCodeGeneratedOn: finalizedOn,
			qrCodeGenerationFailedOn: false,
			reminderEmailQueuedOn: finalizedOn,
			reminderEmailFailedOn: false,
		}, { merge: true });
		await emailRef.create({
			...appointmentEmail(uid, registration, registration.dateTimeSlot, finalizedOn, 'admin-preregistration'),
			// Keep the reviewed instant for stale-request detection and format the stored slot above.
			appointmentDateTime: normalizeDateTime(dateTimeSlot!.dateTime!),
		});
	} catch (error) {
		log.error('Failed to finalize admin pre-registration resources', { uid }, error);
		await deleteQrCode(qrCodeStoragePath).catch(() => undefined);
		await admin.auth().deleteUser(uid);
		await Promise.all([userRef.delete(), registrationRef.delete(), indexRef.delete(), emailRef.delete()]);
		throw new HttpsError('internal', 'Unable to finalize pre-registration setup', serializeError(error));
	}
	return uid;
}
