import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { COLLECTION_SCHEMA, type CreateStaffUser, type StaffAccount } from '../models';
import admin from '../firebase-admin';
import { serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { isOwnerToken } from '../utility/capabilities';
import { createManagedUser } from '../utility/managed-user';
import { normalizeStaffRoles, requireStaffAdmin, validateStaffFields } from '../utility/staff-accounts';

const log = createFunctionLogger('callableCreateStaffUser');

function normalizeEmailAddress(value: string | undefined): string {
	const email = value?.trim().toLowerCase() ?? '';
	const [local, domain, extra] = email.split('@');
	if (!local || !domain?.includes('.') || domain.startsWith('.') || domain.endsWith('.')
		|| extra !== undefined || /\s/.test(email)) {
		throw new HttpsError('invalid-argument', 'A valid email address is required');
	}
	return email;
}

export default async function callableCreateStaffUser(
	request: CallableRequest<CreateStaffUser>,
): Promise<string> {
	requireStaffAdmin(request, log, 'create');
	const data = request.data;
	const emailAddress = normalizeEmailAddress(data?.emailAddress);
	const displayName = data.displayName?.trim();
	const roles = normalizeStaffRoles(Array.isArray(data.roles) ? data.roles : []);
	if (roles.includes('admin') && !isOwnerToken(request.auth?.token)) {
		throw new HttpsError('permission-denied', 'Only a project owner may create an administrator.');
	}
	if (!displayName || !data.password) {
		throw new HttpsError('invalid-argument', 'Missing required staff account fields');
	}
	validateStaffFields(displayName, data.password, roles);
	const uid = await createManagedUser(
		{ email: emailAddress, password: data.password, displayName }, log, 'staff account',
	);
	try {
		await admin.auth().setCustomUserClaims(uid, { roles });
		const now = new Date();
		const account: StaffAccount = {
			uid, displayName, emailAddress, roles, disabled: false, createdOn: now, updatedOn: now,
		};
		await admin.firestore().doc(`${COLLECTION_SCHEMA.staff}/${uid}`).set(account);
	} catch (error) {
		await admin.auth().deleteUser(uid);
		log.error('Failed to finalize staff account', { uid, emailAddress }, error);
		throw new HttpsError('internal', 'Unable to create staff account', serializeError(error));
	}
	return uid;
}
