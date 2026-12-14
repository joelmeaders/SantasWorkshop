import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/v2/https';
import { createDefaultPublicParameters } from '../../../src/models';
import { createOnboardUser } from '../../fixtures/factories';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createFirebaseAdminMock,
	type FirebaseAdminMock,
} from '../../helpers/firebase-admin.mock';

vi.mock('../../../src/utility/registration-review-denylist-access', () => ({
	assertRegistrationReviewAllowed: vi.fn().mockResolvedValue(undefined),
}));

const openSettings = (): ReturnType<typeof createDefaultPublicParameters> => {
	const defaults = createDefaultPublicParameters();
	return {
		...defaults,
		createAccountEnabled: true,
		registrationEnabled: true,
		maintenanceModeEnabled: false,
		weatherModeEnabled: false,
		admin: { ...defaults.admin, preRegistrationEnabled: true },
	};
};

const prepare = vi.fn();
const finalize = vi.fn();
const getPublicParametersForMutation = vi.fn();
const loadSubject = async (
	adminMock: FirebaseAdminMock,
): Promise<typeof import('../../../src/fn/newAccount')> => {
	vi.resetModules();
	vi.doMock('firebase-admin', () => adminMock.module);
	vi.doMock('../../../src/fn/accountProvisioning', () => ({
		prepareAccountProvisioning: prepare,
		finalizeAccountProvisioning: finalize,
	}));
	vi.doMock('../../../src/utility/public-parameters', () => ({
		getPublicParametersForMutation,
	}));
	return import('../../../src/fn/newAccount');
};

describe('newAccount handler', () => {
	afterEach(() => vi.unstubAllEnvs());
	let adminMock: FirebaseAdminMock;
	let newAccount: Awaited<ReturnType<typeof loadSubject>>['default'];
	beforeEach(() => {
		adminMock = createFirebaseAdminMock();
		const auth = adminMock.module.auth();
		adminMock.module.auth.mockReturnValue({
			...auth,
			getUserByEmail: vi
				.fn()
				.mockRejectedValue({ code: 'auth/user-not-found' }),
		});
		prepare.mockReset().mockResolvedValue('new-user-123');
		finalize.mockReset().mockResolvedValue(undefined);
		getPublicParametersForMutation
			.mockReset()
			.mockResolvedValue(openSettings());
		adminMock.createUser.mockResolvedValue({ uid: 'new-user-123' });
		let subject: ReturnType<typeof loadSubject> | undefined;
		newAccount = async (request) => {
			subject ??= loadSubject(adminMock);
			return (await subject).default(request);
		};
	});
	it.each([
		['true', { createAccountEnabled: false }],
		['true', { maintenanceModeEnabled: true }],
		['true', { weatherModeEnabled: true }],
		['false', { createAccountEnabled: false }],
		['false', { maintenanceModeEnabled: true }],
		['false', { weatherModeEnabled: true }],
	] as const)(
		'rejects closed public signup before account writes (emulator=%s): %j',
		async (emulator, settings) => {
			vi.stubEnv('FUNCTIONS_EMULATOR', emulator);
			getPublicParametersForMutation.mockResolvedValue({
				...openSettings(),
				...settings,
			});
			await expect(
				newAccount(createCallableRequest(createOnboardUser())),
			).rejects.toMatchObject({ code: 'failed-precondition' });
			expect(prepare).not.toHaveBeenCalled();
			expect(adminMock.createUser).not.toHaveBeenCalled();
			expect(finalize).not.toHaveBeenCalled();
		},
	);
	it('does not create an account when settings cannot be loaded', async () => {
		getPublicParametersForMutation.mockRejectedValue(
			new HttpsError('unavailable', 'Settings unavailable'),
		);
		await expect(
			newAccount(createCallableRequest(createOnboardUser())),
		).rejects.toMatchObject({ code: 'unavailable' });
		expect(prepare).not.toHaveBeenCalled();
		expect(adminMock.createUser).not.toHaveBeenCalled();
		expect(finalize).not.toHaveBeenCalled();
	});
	it('waits for open settings on the first signup request before creating any account data', async () => {
		let resolveSettings!: (
			settings: ReturnType<typeof createDefaultPublicParameters>,
		) => void;
		getPublicParametersForMutation.mockReturnValue(
			new Promise((resolve) => {
				resolveSettings = resolve;
			}),
		);
		const result = newAccount(createCallableRequest(createOnboardUser()));
		await vi.waitFor(() =>
			expect(getPublicParametersForMutation).toHaveBeenCalledOnce(),
		);
		expect(prepare).not.toHaveBeenCalled();
		expect(adminMock.createUser).not.toHaveBeenCalled();
		expect(finalize).not.toHaveBeenCalled();
		resolveSettings(openSettings());
		await expect(result).resolves.toBe('new-user-123');
		expect(prepare).toHaveBeenCalledOnce();
		expect(adminMock.createUser).toHaveBeenCalledOnce();
	});
	it('resumes only the signed-in account even if public signup is closed or unavailable', async () => {
		await expect(
			newAccount({ data: { resume: true } } as never),
		).rejects.toMatchObject({ code: 'unauthenticated' });
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				fc.boolean(),
				async (uid, unavailable) => {
					if (unavailable)
						getPublicParametersForMutation.mockRejectedValue(
							new HttpsError(
								'unavailable',
								'Settings unavailable',
							),
						);
					else
						getPublicParametersForMutation.mockResolvedValue({
							...openSettings(),
							createAccountEnabled: false,
							maintenanceModeEnabled: true,
							weatherModeEnabled: true,
						});
					finalize.mockClear();
					await expect(
						newAccount(
							createCallableRequest({ resume: true }, { uid }),
						),
					).resolves.toBe(uid);
					expect(finalize).toHaveBeenCalledExactlyOnceWith(uid);
					expect(
						getPublicParametersForMutation,
					).not.toHaveBeenCalled();
					expect(prepare).not.toHaveBeenCalled();
					expect(adminMock.createUser).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 12,
				examples: [
					['existing-user', true],
					['signed-in-owner', false],
				],
			},
		);
	});
	it('allows account creation separately from appointment registration', async () => {
		const settings = openSettings();
		settings.registrationEnabled = false;
		settings.admin.preRegistrationEnabled = false;
		getPublicParametersForMutation.mockResolvedValue(settings);
		await expect(
			newAccount(createCallableRequest(createOnboardUser())),
		).resolves.toBe('new-user-123');
	});

	it.each([undefined, 'en', 'es'] as const)(
		'preserves accepted signup data and language %s without persisting a password',
		async (language) => {
			const input = createOnboardUser({ preferredLanguage: language });
			expect(await newAccount(createCallableRequest(input))).toBe(
				'new-user-123',
			);
			expect(prepare).toHaveBeenCalledWith(
				input.mutationId,
				expect.objectContaining({
					preferredLanguage: language ?? 'en',
					referredBy: input.referredBy,
				}),
			);
			expect(JSON.stringify(prepare.mock.calls)).not.toContain(
				input.password,
			);
			expect(adminMock.createUser).toHaveBeenCalledWith(
				expect.objectContaining({
					uid: 'new-user-123',
					password: input.password,
				}),
			);
			expect(finalize).toHaveBeenCalledWith('new-user-123');
		},
	);
	it('preserves the created identity when final setup fails', async () => {
		finalize.mockRejectedValue(
			new Error('Firestore or Storage unavailable'),
		);
		await expect(
			newAccount(createCallableRequest(createOnboardUser())),
		).rejects.toThrow('unavailable');
		expect(adminMock.deleteUser).not.toHaveBeenCalled();
		expect(adminMock.deleteFile).not.toHaveBeenCalled();
	});
	it('does not create Auth when saving the provisioning intent fails', async () => {
		prepare.mockRejectedValue(new Error('Intent write failed'));
		await expect(
			newAccount(createCallableRequest(createOnboardUser())),
		).rejects.toThrow('Intent write failed');
		expect(adminMock.createUser).not.toHaveBeenCalled();
	});
	it('maps duplicate Auth identities without finalizing them for an unauthenticated caller', async () => {
		adminMock.createUser.mockRejectedValue({
			code: 'auth/email-already-exists',
		});
		await expect(
			newAccount(createCallableRequest(createOnboardUser())),
		).rejects.toMatchObject({ code: 'already-exists' });
		expect(finalize).not.toHaveBeenCalled();
	});

	it('rejects malformed onboarding requests with invalid-argument', async () => {
		await expect(
			newAccount(
				createCallableRequest({
					firstName: 'Buddy',
					lastName: 'Elf',
					emailAddress: 'not-an-email',
					password: 'CandyCane123!',
					password2: 'Mismatch123!',
					zipCode: '80205',
					legal: true,
					newsletter: true,
				} as never),
			),
		).rejects.toMatchObject({ code: 'invalid-argument' });
	});

	it('rejects blank referrals, malformed Other answers and oversized names before creating an account', async () => {
		const invalid = fc.oneof(
			fc.record({
				firstName: fc
					.integer({ min: 101, max: 200 })
					.map((n) => 'A'.repeat(n)),
			}),
			fc.record({
				referredBy: fc.oneof(
					fc.stringMatching(/^ +$/),
					fc.constantFrom('Other:a', 'Other:ab'),
				),
			}),
		);
		await fc.assert(
			fc.asyncProperty(invalid, async (fields) => {
				await expect(
					newAccount(
						createCallableRequest(createOnboardUser(fields)),
					),
				).rejects.toMatchObject({ code: 'invalid-argument' });
				expect(adminMock.createUser).not.toHaveBeenCalled();
			}),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					[{ firstName: 'A'.repeat(101) }],
					[{ referredBy: '  ' }],
					[{ referredBy: 'Other:ab' }],
				],
			},
		);
	});
	it('normalizes the Other referral answer before saving intent', async () => {
		await newAccount(
			createCallableRequest(
				createOnboardUser({ referredBy: ' Other:  Neighbor  ' }),
			),
		);
		expect(prepare).toHaveBeenCalledWith(
			expect.any(String),
			expect.objectContaining({ referredBy: 'Other:Neighbor' }),
		);
	});
	it('accepts only exact password pairs of 8–40 characters and preserves whitespace', async () => {
		const passwords = fc.oneof(
			fc.string({ maxLength: 48 }),
			fc.constantFrom(null, undefined, 123, {}),
		);
		const padded = ' winter-pass-2026 ';
		await fc.assert(
			fc.asyncProperty(
				passwords,
				fc.boolean(),
				async (value, mismatch) => {
					adminMock.createUser.mockClear();
					adminMock.batchCreate.mockClear();
					const password = mismatch ? padded : value;
					const request = createCallableRequest(
						createOnboardUser({
							password,
							password2: value,
						} as never),
					);
					if (
						password === value &&
						typeof value === 'string' &&
						value.length >= 8 &&
						value.length <= 40
					) {
						await newAccount(request);
						expect(adminMock.createUser).toHaveBeenCalledWith(
							expect.objectContaining({ password: value }),
						);
					} else {
						await expect(newAccount(request)).rejects.toMatchObject(
							{ code: 'invalid-argument' },
						);
						expect(adminMock.createUser).not.toHaveBeenCalled();
						expect(adminMock.batchCreate).not.toHaveBeenCalled();
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 40,
				examples: [
					[padded, false],
					[padded.trim(), true],
					[padded.trimStart(), true],
					[padded.trimEnd(), true],
					['winter pass 2026', false],
					['a'.repeat(7), false],
					['a'.repeat(8), false],
					['a'.repeat(40), false],
					['a'.repeat(41), false],
				],
			},
		);
	});
});
