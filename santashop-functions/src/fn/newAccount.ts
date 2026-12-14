import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { type OnboardUser, SIGNUP_PASSWORD_MIN_LENGTH as min, SIGNUP_PASSWORD_MAX_LENGTH as max } from '../models';
import {
	CallableValidationError, requireAuthenticatedUid, requireBoolean, requireCallableData, requireContactNames,
	requireEmailAddress, requireTrimmedString, requireZipCodeValue, throwMappedAuthHttpsError, withCallableValidation,
} from '../utility/callable-validation';
import { normalizeEmailLanguage } from '../utility/email-templates';
import { getErrorCode } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { getPublicParametersForMutation } from '../utility/public-parameters';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { prepareAccountProvisioning, finalizeAccountProvisioning } from './accountProvisioning';
import { requireMutationId } from './registrationMutationSupport';

const log = createFunctionLogger('newAccount');

function requirePassword(value: unknown, label: string): string {
	if (typeof value !== 'string') throw new CallableValidationError(label + ' must be a string.');
	if (value.length < min || value.length > max)
		throw new CallableValidationError(`${label} must be between ${min} and ${max} characters.`);
	return value;
}

function requireReferredBy(value: unknown): string {
	const answer = requireTrimmedString(value, 'Referred by', 200);
	if (answer === 'Other') throw new CallableValidationError('An answer is required when Other is selected.');
	if (!answer.startsWith('Other:')) return answer;
	const other = requireTrimmedString(answer.slice('Other:'.length), 'Other referral answer');
	if (other.length < 3 || other.length > 20)
		throw new CallableValidationError('Other referral answer must be between 3 and 20 characters.');
	return `Other:${other}`;
}

async function createAccount(input: unknown): Promise<string> {
	const { mutationId, password, ...profile } = withCallableValidation(() => {
		const data = requireCallableData(input);
		const secret = requirePassword(data['password'], 'Password');
		if (secret !== requirePassword(data['password2'], 'Password confirmation'))
			throw new CallableValidationError('Password confirmation must match the password.');
		if (!requireBoolean(data['legal'], 'Accepted legal terms'))
			throw new CallableValidationError('Terms of service and privacy policy must be accepted.');

		// Persisted signup fingerprints depend on the order of the profile fields.
		return {
			mutationId: requireMutationId(data['mutationId']),
			password: secret,
			preferredLanguage: normalizeEmailLanguage(data['preferredLanguage']),
			...requireContactNames(data, 100),
			emailAddress: requireEmailAddress(data['emailAddress']),
			zipCode: requireZipCodeValue(data['zipCode']),
			referredBy: requireReferredBy(data['referredBy']),
			newsletter: data['newsletter'] === true,
		};
	});
	const parameters = await getPublicParametersForMutation();
	if (!parameters?.createAccountEnabled || parameters.maintenanceModeEnabled || parameters.weatherModeEnabled)
		throw new HttpsError('failed-precondition', 'Account creation is currently unavailable.');

	const email = profile.emailAddress;
	await assertRegistrationReviewAllowed(admin.firestore(), { email });
	const auth = admin.auth();
	try {
		await auth.getUserByEmail(email);
		throw new HttpsError('already-exists', 'This account already exists. Sign in to continue setup.');
	} catch (error) {
		if (error instanceof HttpsError) throw error;
		if (getErrorCode(error) !== 'auth/user-not-found') throwMappedAuthHttpsError(error, 'Unable to create the account.');
	}
	const uid = await prepareAccountProvisioning(mutationId, profile);
	try {
		await auth.createUser({
			uid, email, password, disabled: false, displayName: `${profile.firstName} ${profile.lastName}`,
		});
	} catch (error) {
		log.warn('Signup Auth creation did not return success', { uid, errorCode: getErrorCode(error) });
		throwMappedAuthHttpsError(error, 'Unable to create the account.');
	}
	return uid;
}

export default async function newAccount(request: CallableRequest<OnboardUser | { resume: true }>): Promise<string> {
	const input = request.data;
	const resume = typeof input === 'object' && input !== null && 'resume' in input && input.resume === true;
	const uid = resume ? requireAuthenticatedUid(request) : await createAccount(input);
	await finalizeAccountProvisioning(uid);
	return uid;
}
