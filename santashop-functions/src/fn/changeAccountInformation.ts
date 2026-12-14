import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { type ChangeUserInfo, COLLECTION_SCHEMA } from '../models';
import {
	requireAuthenticatedUid, requireCallableData, requireContactNames,
	requireZipCodeValue, throwMappedAuthHttpsError, withCallableValidation,
} from '../utility/callable-validation';
import { serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { searchContact } from '../utility/registration-documents';

const log = createFunctionLogger('changeAccountInformation');

export default async function changeAccountInformation(request: CallableRequest<ChangeUserInfo>): Promise<boolean> {
	const uid = requireAuthenticatedUid(request);
	const data = withCallableValidation(() => {
		const input = requireCallableData(request.data);
		return { ...requireContactNames(input), zipCode: requireZipCodeValue(input['zipCode']) };
	});
	try {
		await admin.auth().updateUser(uid, { displayName: `${data.firstName} ${data.lastName}` });
	} catch (error) {
		log.error('Failed to update auth profile during account update', { uid }, error);
		throwMappedAuthHttpsError(error, 'Unable to update account information.');
	}

	const db = admin.firestore();
	const batch = db.batch();
	batch.set(db.doc(`${COLLECTION_SCHEMA.users}/${uid}`), data, { merge: true });
	batch.set(db.doc(`${COLLECTION_SCHEMA.registrationSearchIndex}/${uid}`), searchContact(data), { merge: true });
	batch.set(db.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`), data, { merge: true });
	try {
		await batch.commit();
		return true;
	} catch (error) {
		log.error('Failed to update account information', { uid, updatedFields: Object.keys(data).sort((a, b) => a.localeCompare(b, 'en')) }, error);
		throw new HttpsError('internal', 'Error updating user document', serializeError(error));
	}
}
