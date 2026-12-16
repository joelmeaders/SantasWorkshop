import { HttpsError } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { getErrorCode, getErrorMessage } from './errors';
import type { FunctionLogger } from './observability';

export async function createManagedUser(
	profile: { email: string; password: string; displayName: string },
	log: FunctionLogger,
	purpose: 'staff account' | 'pre-registration',
): Promise<string> {
	try {
		const user = await admin.auth().createUser({ ...profile, disabled: false });
		return user.uid;
	} catch (error) {
		const metadata = purpose === 'staff account'
			? { emailAddress: profile.email }
			: { targetEmailAddress: profile.email };
		log.error(`Failed to create auth user for ${purpose}`, metadata, error);
		const code = getErrorCode(error);
		throw new HttpsError(
			code === 'auth/email-already-exists' ? 'already-exists' : 'unknown',
			code ?? '',
			getErrorMessage(error),
		);
	}
}
