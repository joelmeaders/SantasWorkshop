import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { DeleteStaffUser } from '../models';
import admin from '../firebase-admin';
import { serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { isAdminToken, isOwnerToken } from '../utility/capabilities';
import { requireStaffAdmin, staffTarget } from '../utility/staff-accounts';

const log = createFunctionLogger('callableDeleteStaffUser');

export default async function callableDeleteStaffUser(
	request: CallableRequest<DeleteStaffUser>,
): Promise<void> {
	const uid = request.data?.uid;
	requireStaffAdmin(request, log, 'delete', uid);
	const { ref, claims } = await staffTarget(uid);
	if (isOwnerToken(claims)) {
		throw new HttpsError('failed-precondition', 'Owner accounts must be transferred and revoked outside the app.');
	}
	if (isAdminToken(claims) && !isOwnerToken(request.auth?.token)) {
		throw new HttpsError('permission-denied', 'Only a project owner may delete an administrator.');
	}
	if (uid === request.auth?.uid) {
		throw new HttpsError('failed-precondition', 'You cannot delete your own account');
	}
	try {
		await admin.auth().deleteUser(uid);
		await ref.delete();
	} catch (error) {
		log.error('Failed to delete staff account', { uid }, error);
		throw new HttpsError('internal', 'Unable to delete staff account', serializeError(error));
	}
}
