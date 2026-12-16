import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

import {
	isOwnerToken, canManageRegistrationReviewToken,
} from '@santashop/models';
export { isOwnerToken, isAdminToken, canCheckInToken, canManageRegistrationReviewToken } from '@santashop/models';

type AuthToken = Record<string, unknown>;

export const requireOwner = (
	request: CallableRequest<unknown>,
): { uid: string; token: AuthToken } => {
	const uid = request.auth?.uid;
	const token = request.auth?.token as AuthToken | undefined;

	if (!uid) {
		throw new HttpsError('unauthenticated', 'Authentication is required.');
	}

	if (!isOwnerToken(token)) {
		throw new HttpsError(
			'permission-denied',
			'Project owner access is required.',
		);
	}

	return { uid, token: token ?? {} };
};

export const requireRecentAuthentication = (
	token: AuthToken,
	now = new Date(),
	maxAgeSeconds = 300,
): void => {
	const authTime = token['auth_time'];
	if (
		typeof authTime !== 'number' ||
		!Number.isFinite(authTime) ||
		authTime <= 0 ||
		authTime > now.getTime() / 1000 ||
		now.getTime() / 1000 - authTime > maxAgeSeconds
	) {
		throw new HttpsError(
			'failed-precondition',
			'Reauthentication is required before starting this operation.',
		);
	}
};

export const requireRegistrationReviewAccess = (
	request: CallableRequest<unknown>,
): string => {
	const uid = request.auth?.uid;
	if (!uid) {
		throw new HttpsError('unauthenticated', 'Authentication is required.');
	}
	if (!canManageRegistrationReviewToken(request.auth?.token)) {
		throw new HttpsError(
			'permission-denied',
			'Registration review permission is required.',
		);
	}
	return uid;
};
