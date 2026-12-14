import type { DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, STAFF_ROLES, type StaffRole } from '../models';
import { isAdminToken } from './capabilities';
import type { FunctionLogger } from './observability';

export function requireStaffAdmin(
	request: CallableRequest<unknown>,
	log: FunctionLogger,
	action: 'create' | 'update' | 'delete',
	targetUid?: string,
): void {
	if (isAdminToken(request.auth?.token)) return;
	log.warn(`Non-admin attempted to ${action} a staff account`, {
		actorUid: request.auth?.uid ?? null,
		...(action === 'create' ? {} : { targetStaffUid: targetUid ?? null }),
	});
	throw new HttpsError('permission-denied', 'You do not have permission to manage staff accounts');
}

export async function staffTarget(uid: string): Promise<{
	ref: DocumentReference;
	claims?: Record<string, unknown>;
}> {
	if (!uid) throw new HttpsError('invalid-argument', 'A staff account uid is required');
	const ref = admin.firestore().doc(`${COLLECTION_SCHEMA.staff}/${uid}`);
	if (!(await ref.get()).exists) throw new HttpsError('not-found', 'Staff account not found');
	return { ref, claims: (await admin.auth().getUser(uid)).customClaims };
}

export function normalizeStaffRoles(roles: StaffRole[]): StaffRole[] {
	const unique = new Set(roles);
	for (const role of unique) {
		if (!STAFF_ROLES.includes(role)) {
			throw new HttpsError('invalid-argument', `Unsupported staff role: ${role}`);
		}
	}
	if (unique.has('registration-review') && !unique.has('admin')) {
		throw new HttpsError('invalid-argument', 'Registration review requires the administrator role.');
	}
	if (unique.has('admin')) unique.add('checkin');
	return [...unique];
}

export function validateStaffFields(displayName?: string, password?: string, roles?: StaffRole[]): void {
	if (displayName !== undefined && displayName.length < 2) {
		throw new HttpsError('invalid-argument', 'Display name must be at least 2 characters long');
	}
	if (password !== undefined && password.length < 8) {
		throw new HttpsError('invalid-argument', 'Password must be at least 8 characters long');
	}
	if (roles?.length === 0) {
		throw new HttpsError('invalid-argument', 'At least one role must be assigned');
	}
}
