import { searchContact } from '../utility/registration-documents';
import { type ChangeUserInfo, COLLECTION_SCHEMA } from '../models';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { createFunctionLogger } from '../utility/observability';
import { serializeError } from '../utility/errors';
import {
	requireAuthenticatedUid,
	requireCallableData,
	requireTrimmedString,
	requireZipCodeValue,
	throwMappedAuthHttpsError,
	withCallableValidation,
} from '../utility/callable-validation';

const log = createFunctionLogger('changeAccountInformation');

export default async function changeAccountInformation(
	request: CallableRequest<ChangeUserInfo>,
): Promise<boolean> {
	const uid = requireAuthenticatedUid(request);
	const data = withCallableValidation(() => {
		const requestData = requireCallableData(request.data);
		return {
			firstName: requireTrimmedString(
				requestData['firstName'],
				'First name',
			),
			lastName: requireTrimmedString(
				requestData['lastName'],
				'Last name',
			),
			zipCode: requireZipCodeValue(requestData['zipCode']),
		};
	});

	try {
		await admin.auth().updateUser(uid, {
			displayName: `${data.firstName} ${data.lastName}`,
		});
	} catch (error) {
		log.error(
			'Failed to update auth profile during account update',
			{ uid },
			error,
		);
		throwMappedAuthHttpsError(
			error,
			'Unable to update account information.',
		);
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
		log.error(
			'Failed to update account information',
			{
				uid,
				updatedFields: Object.keys(data ?? {}).sort((left, right) =>
					left.localeCompare(right),
				),
			},
			error,
		);
		throw new HttpsError(
			'internal',
			'Error updating user document',
			serializeError(error),
		);
	}
}
