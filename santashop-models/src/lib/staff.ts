import { staffAdmin, staffCheckIn, staffReview } from './staff-access-policy';

export type StaffRole = 'admin' | 'checkin' | 'registration-review';

export const STAFF_ROLES: readonly StaffRole[] = [
	'admin',
	'checkin',
	'registration-review',
];

export const STAFF_PASSWORD_MIN_LENGTH = 8;

export function validStaffDisplayName(name: unknown): boolean {
	return typeof name === 'string' && name.trim().length >= 2;
}

export function effectiveStaffRoles(roles: readonly StaffRole[]): StaffRole[] {
	const unique = new Set(roles);
	if (unique.has('admin')) unique.add('checkin');
	return [...unique];
}

export function reviewNeedsAdmin(roles: readonly StaffRole[]): boolean {
	return roles.includes('registration-review') && !roles.includes('admin');
}

export interface StaffClaims {
	readonly [claim: string]: unknown;
	readonly owner?: unknown;
	readonly roles?: unknown;
}

type Claims = StaffClaims | null | undefined;

function assigned(claims: Claims, role: StaffRole): boolean {
	return !Array.isArray(claims) && Array.isArray(claims?.roles) && claims.roles.includes(role);
}

export const isOwnerToken = (claims: Claims): boolean => !Array.isArray(claims) && claims?.owner === true;
export const isAdminToken = (claims: Claims): boolean =>
	staffAdmin(isOwnerToken(claims), assigned(claims, 'admin'));
export const canCheckInToken = (claims: Claims): boolean =>
	staffCheckIn(isOwnerToken(claims), assigned(claims, 'admin'), assigned(claims, 'checkin'));

// Review is an additional grant. Neither admin nor review on its own is sufficient.
export const canManageRegistrationReviewToken = (claims: Claims): boolean =>
	staffReview(isOwnerToken(claims), assigned(claims, 'admin'), assigned(claims, 'registration-review'));

export interface StaffAccount {
	uid: string;
	displayName: string;
	emailAddress: string;
	roles: StaffRole[];
	disabled: boolean;
	createdOn: Date;
	updatedOn: Date;
}

export interface CreateStaffUser {
	emailAddress: string;
	displayName: string;
	password: string;
	roles: StaffRole[];
}

export interface UpdateStaffUser {
	uid: string;
	displayName?: string;
	roles?: StaffRole[];
	newPassword?: string;
	disabled?: boolean;
}

export interface DeleteStaffUser {
	uid: string;
}
