import type { DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA, STAFF_PASSWORD_MIN_LENGTH, STAFF_ROLES, effectiveStaffRoles, reviewNeedsAdmin,
	validStaffDisplayName, type CreateStaffUser, type DeleteStaffUser, type StaffAccount, type StaffRole, type UpdateStaffUser,
} from '../models';
import { isAdminToken, isOwnerToken } from '../utility/capabilities';
import { storedDate } from '../utility/date-time-format';
import { getErrorCode, getErrorMessage, serializeError } from '../utility/errors';
import { createManagedUser } from '../utility/managed-user';
import { createFunctionLogger, type FunctionLogger } from '../utility/observability';

function requireStaffAdmin(
	request: CallableRequest<unknown>, action: 'Create' | 'Update' | 'Delete', targetUid?: string,
): FunctionLogger {
	const log = createFunctionLogger(`callable${action}StaffUser`);
	if (isAdminToken(request.auth?.token)) return log;
	log.warn(`Non-admin attempted to ${action.toLowerCase()} a staff account`, {
		actorUid: request.auth?.uid ?? null,
		...(action === 'Create' ? {} : { targetStaffUid: targetUid ?? null }),
	});
	throw new HttpsError('permission-denied', 'You do not have permission to manage staff accounts');
}

async function staffTarget(uid: string): Promise<{
	ref: DocumentReference;
	claims?: Record<string, unknown>;
}> {
	if (typeof uid !== 'string' || !uid || uid.includes('/'))
		throw new HttpsError('invalid-argument', 'A staff account uid is required');
	const ref = admin.firestore().doc(`${COLLECTION_SCHEMA.staff}/${uid}`);
	if (!(await ref.get()).exists) throw new HttpsError('not-found', 'Staff account not found');
	return { ref, claims: (await admin.auth().getUser(uid)).customClaims };
}

function normalizeStaffRoles(roles: StaffRole[]): StaffRole[] {
	const unique = effectiveStaffRoles(roles);
	for (const role of unique) {
		if (!STAFF_ROLES.includes(role)) {
			throw new HttpsError('invalid-argument', `Unsupported staff role: ${role}`);
		}
	}
	if (reviewNeedsAdmin(unique)) {
		throw new HttpsError('invalid-argument', 'Registration review requires the administrator role.');
	}
	return unique;
}

function validateStaffFields(displayName?: string, password?: string, roles?: StaffRole[]): void {
	if (displayName !== undefined && !validStaffDisplayName(displayName)) {
		throw new HttpsError('invalid-argument', 'Display name must be at least 2 characters long');
	}
	if (password !== undefined && (typeof password !== 'string' || password.length < STAFF_PASSWORD_MIN_LENGTH)) {
		throw new HttpsError('invalid-argument', 'Password must be at least 8 characters long');
	}
	if (roles?.length === 0) {
		throw new HttpsError('invalid-argument', 'At least one role must be assigned');
	}
}

function normalizeEmailAddress(value: string | undefined): string {
	const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
	const [local, domain, extra] = email.split('@');
	if (!local || !domain?.includes('.') || domain.startsWith('.') || domain.endsWith('.')
		|| extra !== undefined || /\s/.test(email)) {
		throw new HttpsError('invalid-argument', 'A valid email address is required');
	}
	return email;
}

export async function callableCreateStaffUser(
	request: CallableRequest<CreateStaffUser>,
): Promise<string> {
	const log = requireStaffAdmin(request, 'Create');
	const data = request.data;
	const emailAddress = normalizeEmailAddress(data?.emailAddress);
	const displayName = typeof data.displayName === 'string' ? data.displayName.trim() : '';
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
	const ref = admin.firestore().doc(`${COLLECTION_SCHEMA.staff}/${uid}`);
	let createdOn: Date | undefined;
	try {
		await admin.auth().setCustomUserClaims(uid, { roles });
		createdOn = new Date();
		await ref.create({
			uid, displayName, emailAddress, roles, disabled: false, createdOn, updatedOn: createdOn,
		} satisfies StaffAccount);
	} catch (error) {
		// A committed profile may outlive its acknowledgement. Only the same creation counts.
		const saved = createdOn && (await ref.get().catch(() => undefined))?.data();
		if (createdOn && saved?.['uid'] === uid && saved['emailAddress'] === emailAddress &&
			storedDate(saved['createdOn'])?.getTime() === createdOn.getTime()) return uid;
		await admin.auth().deleteUser(uid);
		log.error('Failed to finalize staff account', { uid, emailAddress }, error);
		throw new HttpsError('internal', 'Unable to create staff account', serializeError(error));
	}
	return uid;
}

export async function callableUpdateStaffUser(
	request: CallableRequest<UpdateStaffUser>,
): Promise<void> {
	const data = request.data;
	const uid = data?.uid;
	const log = requireStaffAdmin(request, 'Update', uid);
	const { ref, claims } = await staffTarget(uid);
	if (data.roles !== undefined && !Array.isArray(data.roles)) {
		throw new HttpsError('invalid-argument', 'Staff roles must be an array.');
	}
	if ((isAdminToken(claims) || data.roles?.includes('admin')) && !isOwnerToken(request.auth?.token)) {
		throw new HttpsError('permission-denied', 'Only a project owner may alter an administrator account.');
	}

	const displayName = typeof data.displayName === 'string' ? data.displayName.trim() : data.displayName;
	const password = data.newPassword === '' ? undefined : data.newPassword;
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
		await ref.update({ ...profile, ...(roles && { roles }), updatedOn: new Date() });
	} catch (error) {
		log.error('Failed to update staff account', { uid }, error);
		const code = getErrorCode(error);
		if (code === 'auth/email-already-exists') {
			throw new HttpsError('already-exists', code, getErrorMessage(error));
		}
		throw new HttpsError('internal', 'Unable to update staff account', serializeError(error));
	}
}

export async function callableDeleteStaffUser(
	request: CallableRequest<DeleteStaffUser>,
): Promise<void> {
	const uid = request.data?.uid;
	const log = requireStaffAdmin(request, 'Delete', uid);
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
