import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { UpdateStaffUser } from '../models';
import admin from '../firebase-admin';
import { getErrorCode, getErrorMessage, serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { isAdminToken, isOwnerToken } from '../utility/capabilities';
import {
	normalizeStaffRoles, requireStaffAdmin, staffTarget, validateStaffFields,
} from '../utility/staff-accounts';

const log = createFunctionLogger('callableUpdateStaffUser');

export default async function callableUpdateStaffUser(
	request: CallableRequest<UpdateStaffUser>,
): Promise<void> {
	const data = request.data;
	const uid = data?.uid;
	requireStaffAdmin(request, log, 'update', uid);
	const { ref, claims } = await staffTarget(uid);
	if (data.roles !== undefined && !Array.isArray(data.roles)) {
		throw new HttpsError('invalid-argument', 'Staff roles must be an array.');
	}
	if ((isAdminToken(claims) || data.roles?.includes('admin')) && !isOwnerToken(request.auth?.token)) {
		throw new HttpsError('permission-denied', 'Only a project owner may alter an administrator account.');
	}

	const displayName = data.displayName === undefined ? undefined : data.displayName.trim();
	const password = data.newPassword !== undefined && data.newPassword.length > 0
		? data.newPassword : undefined;
	validateStaffFields(displayName, password, data.roles);
	const roles = data.roles && normalizeStaffRoles(data.roles);
	const profile = {
		...(displayName === undefined ? {} : { displayName }),
		...(data.disabled === undefined ? {} : { disabled: data.disabled }),
	};
	try {
		if (password || Object.keys(profile).length) {
			await admin.auth().updateUser(uid, password ? { ...profile, password } : profile);
		}
		if (roles) await admin.auth().setCustomUserClaims(uid, { ...claims, roles });
		await ref.set({ ...profile, ...(roles && { roles }), updatedOn: new Date() }, { merge: true });
	} catch (error) {
		log.error('Failed to update staff account', { uid }, error);
		const code = getErrorCode(error);
		if (code === 'auth/email-already-exists') {
			throw new HttpsError('already-exists', code, getErrorMessage(error));
		}
		throw new HttpsError('internal', 'Unable to update staff account', serializeError(error));
	}
}
