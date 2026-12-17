import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { createMock, deferred } from '../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, firstValueFrom, Subject, Observable } from 'rxjs';
import type { IdTokenResult, User, UserCredential } from 'firebase/auth';
import { StaffAccess } from './staff-access';
import { AuthService } from './auth.service';
import { AuthWrapper } from './_auth-wrapper';
import { FunctionsWrapper } from './_functions-wrapper';

describe('AuthService', () => {
	let service: AuthService;
	let auth: Mocked<AuthWrapper>;
	let functions: Mocked<FunctionsWrapper>;
	let authState$: BehaviorSubject<User | null>;

	const credential = (user: User): UserCredential =>
		({ user }) as UserCredential;
	const passwords = fc.string({ minLength: 1, maxLength: 40 });
	const address = fc.nat().map((n) => 'next' + n + '@example.com');

	const mockUser = {
		email: 'test@test.com',
		uid: '12345',
		reload: vi.fn().mockResolvedValue(undefined),
		getIdToken: vi.fn().mockResolvedValue('fresh-token'),
		getIdTokenResult() {
			return Promise.resolve({});
		},
	} as unknown as User;

	beforeEach(() => {
		auth = createMock<AuthWrapper>([
			'authState',
			'currentUser',
			'reloadCurrentUser',
			'getCurrentUserToken',
			'updatePassword',
			'signInWithEmailAndPassword',
			'reauthenticateWithPassword',
			'signOut',
		]);
		functions = createMock<FunctionsWrapper>([
			'requestPasswordReset',
			'updateEmailAddress',
		]);
		authState$ = new BehaviorSubject<User | null>(mockUser);
		auth.authState.mockReturnValue(authState$);
		auth.currentUser.mockReturnValue(mockUser);
		auth.reloadCurrentUser.mockResolvedValue(mockUser);
		auth.signInWithEmailAndPassword.mockResolvedValue(credential(mockUser));
		TestBed.configureTestingModule({
			providers: [
				{ provide: AuthWrapper, useValue: auth },
				{ provide: FunctionsWrapper, useValue: functions },
			],
		});
		service = TestBed.inject(AuthService);
	});

	it('requests a reset without exposing account information to the caller', async () => {
		const request = functions.requestPasswordReset.mockResolvedValue({
			data: { accepted: true },
		});
		await fc.assert(
			fc.asyncProperty(fc.emailAddress(), async (email) => {
				request.mockClear();
				await expect(
					service.resetPassword(email),
				).resolves.toBeUndefined();
				expect(request).toHaveBeenCalledExactlyOnceWith(email);
			}),
			{ seed: 20261213, numRuns: 10 },
		);
	});
	it('currentUser$ emits the refreshed identity for cached consumers', async () => {
		const refreshedUser = {
			...mockUser,
			displayName: 'Updated Name',
		} as User;
		const values: (User | null)[] = [];
		const subscription = service.currentUser$.subscribe((value) =>
			values.push(value),
		);
		auth.reloadCurrentUser.mockResolvedValue(refreshedUser);

		await service.refreshCurrentUser();

		expect(auth.authState).toHaveBeenCalledTimes(1);
		expect(values).toEqual([mockUser, refreshedUser]);
		subscription.unsubscribe();
	});

	it('emits each identity change once, including sign-out and return after a refresh', async () => {
		const identity = fc.constantFrom(null, '12345', 'other');
		await fc.assert(
			fc.asyncProperty(
				fc.array(identity, { maxLength: 12 }),
				async (ids) => {
					authState$.next(mockUser);
					expect(service.emailAndUid()).toMatchObject({
						uid: '12345',
						emailAddress: 'test@test.com',
					});
					const previous = service.session();
					const values: (string | null)[] = [];
					const sub = service.uid$.subscribe((uid) =>
						values.push(uid),
					);
					try {
						await service.refreshCurrentUser();
						expect(service.session()).toBe(previous);
						for (const uid of ids)
							authState$.next(
								uid === null ? null : { ...mockUser, uid },
							);
						const sequence = ['12345', ...ids];
						expect(service.session()?.uid).toBe(sequence.at(-1));
						expect(service.session() === previous).toBe(ids.every(uid => uid === '12345'));
						expect(values).toEqual(
							sequence.filter(
								(uid, i) => uid !== sequence[i - 1],
							),
						);
					} finally {
						sub.unsubscribe();
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 30,
				examples: [[[null, '12345']], [[]]],
			},
		);
	});

	it('recomputes staff privileges for each signed-in identity', async () => {
		const access = TestBed.inject(StaffAccess);
		const grants = fc.subarray(['checkin', 'stats', 'admin']);
		await fc.assert(
			fc.asyncProperty(fc.boolean(), grants, async (owner, roles) => {
				const claims = { owner, roles };
				authState$.next({
					...mockUser,
					getIdTokenResult: vi.fn().mockResolvedValue({ claims }),
				});
				await firstValueFrom(access.claimsResolved$);
				const admin = owner || roles.includes('admin');
				const checkin = admin || roles.includes('checkin');
				expect(access.roles()).toEqual(roles);
				expect(access.isAdmin()).toBe(admin);
				expect(access.isOwner()).toBe(owner);
				expect(access.isCheckin()).toBe(checkin);
				expect(access.hasRole('admin')).toBe(
					admin,
				);
			}),
			{
				seed: 20261213,
				numRuns: 32,
				examples: [
					[false, ['checkin', 'stats']],
					[false, []],
					[true, []],
				],
			},
		);
	});

	it('requires a signed-in user and refreshes the token after reauthentication', async () => {
		await fc.assert(
			fc.asyncProperty(passwords, async (secret) => {
				vi.clearAllMocks();
				auth.currentUser.mockReturnValueOnce(null);
				await expect(service.reauthenticate(secret)).rejects.toThrow(
					'User must be signed in.',
				);
				expect(auth.reauthenticateWithPassword).not.toHaveBeenCalled();
				await service.reauthenticate(secret);
				expect(
					auth.reauthenticateWithPassword,
				).toHaveBeenCalledExactlyOnceWith(mockUser, secret);
				expect(mockUser.getIdToken).toHaveBeenCalledExactlyOnceWith(
					true,
				);
			}),
			{ seed: 20261213, numRuns: 12 },
		);
	});
	it('requires a signed-in user and valid credentials before changing password or email', async () => {
		const signIn = auth.signInWithEmailAndPassword;
		const updateEmail = functions.updateEmailAddress;
		const email = 'test2@test.com';
		const failed = new Error('Sign in failed');
		await fc.assert(
			fc.asyncProperty(passwords, async (password) => {
				for (const change of [
					(): Promise<unknown> =>
						service.changePassword(password, 'newPass'),
					(): Promise<unknown> =>
						service.changeEmailAddress(password, email),
				]) {
					vi.clearAllMocks();
					auth.currentUser.mockReturnValue(null);
					await expect(change()).rejects.toThrow(
						'User cannot be null',
					);
					expect(signIn).not.toHaveBeenCalled();
					auth.currentUser.mockReturnValue(mockUser);
					signIn.mockRejectedValueOnce(failed);
					await expect(change()).rejects.toBe(failed);
					expect(signIn).toHaveBeenCalledExactlyOnceWith(
						mockUser.email,
						password,
					);
					expect(auth.updatePassword).not.toHaveBeenCalled();
					expect(updateEmail).not.toHaveBeenCalled();
				}
				vi.clearAllMocks();

				await service.changePassword(password, 'newPass');
				expect(signIn).toHaveBeenCalledWith(mockUser.email, password);
				expect(auth.updatePassword).toHaveBeenCalledWith(
					mockUser,
					'newPass',
				);
			}),
			{ seed: 20261213, numRuns: 15 },
		);
	});
	it('does not submit a password or change request for an identity without an email address', async () => {
		auth.reloadCurrentUser.mockResolvedValueOnce({ ...mockUser, email: null } as User);
		await expect(service.changePassword('old', 'new')).rejects.toThrow('email address');
		expect(auth.signInWithEmailAndPassword).not.toHaveBeenCalled();
		auth.signInWithEmailAndPassword.mockResolvedValueOnce(credential({ ...mockUser, email: null } as User));
		await expect(service.changeEmailAddress('old', 'next@example.test')).rejects.toThrow('email address');
		expect(functions.updateEmailAddress).not.toHaveBeenCalled();
	});

	it('signs in at the new address and uses that identity for a subsequent password change', async () => {
		const signIn = auth.signInWithEmailAndPassword;
		await fc.assert(
			fc.asyncProperty(
				address,
				passwords,
				passwords,
				async (email, secret, next) => {
					vi.clearAllMocks();
					const updated = { ...mockUser, email };
					auth.currentUser
						.mockReturnValueOnce(mockUser)
						.mockReturnValue(updated);
					auth.reloadCurrentUser
						.mockResolvedValueOnce(mockUser)
						.mockResolvedValue(updated);
					signIn
						.mockResolvedValueOnce(credential(mockUser))
						.mockResolvedValue(credential(updated));
					await service.changeEmailAddress(secret, email);
					expect(signIn.mock.calls).toEqual([
						[mockUser.email, secret],
						[email, secret],
					]);
					expect(
						functions.updateEmailAddress,
					).toHaveBeenCalledExactlyOnceWith({
						emailAddress: email,
						mutationId: expect.any(String),
						expectedEmailAddress: mockUser.email,
					});
					await service.changePassword(secret, next);
					expect(service.emailChangeRecovery).toBeUndefined();
					expect(signIn).toHaveBeenLastCalledWith(email, secret);
					expect(auth.updatePassword).toHaveBeenCalledExactlyOnceWith(
						updated,
						next,
					);
				},
			),
			{ seed: 20261213, numRuns: 12 },
		);
	});

	it('recovers the changed login and retries the original request or its server-supplied ID', async () => {
		const update = functions.updateEmailAddress;
		const signIn = auth.signInWithEmailAndPassword;
		await fc.assert(
			fc.asyncProperty(
				address,
				passwords,
				fc.boolean(),
				fc.option(fc.uuid(), { nil: undefined }),
				async (email, secret, expired, mutationId) => {
					vi.clearAllMocks();
					const updated = { ...mockUser, email };
					const reload =
						auth.reloadCurrentUser.mockResolvedValueOnce(mockUser);
					if (expired)
						reload.mockRejectedValueOnce({
							code: 'auth/user-token-expired',
						});
					reload.mockResolvedValue(updated);
					signIn
						.mockResolvedValueOnce(credential(mockUser))
						.mockResolvedValue(credential(updated));
					const cause = mutationId
						? {
								code: 'functions/unavailable',
								details: {
									reason: 'email-change-incomplete',
									targetEmailAddress: email,
									mutationId,
								},
							}
						: new Error('Response lost');
					update
						.mockRejectedValueOnce(cause)
						.mockResolvedValue({ data: true });
					const change = (): Promise<void> =>
						service.changeEmailAddress(secret, email);
					await expect(change()).rejects.toMatchObject({
						message: expect.stringContaining(
							'Your sign-in email is ' +
								email +
								'. Save the same email again',
						),
						cause,
						emailChangeRecovery: {
							uid: mockUser.uid,
							emailAddress: email,
						},
					});
					expect(service.emailChangeRecovery).toEqual({
						uid: mockUser.uid,
						emailAddress: email,
					});
					auth.currentUser.mockReturnValueOnce(null);
					expect(service.emailChangeRecovery).toBeUndefined();
					expect(signIn).toHaveBeenLastCalledWith(email, secret);
					const [first] = update.mock.calls[0];
					expect(first).toEqual({
						emailAddress: email,
						expectedEmailAddress: mockUser.email,
						mutationId: expect.any(String),
					});
					await change();
					expect(service.emailChangeRecovery).toBeUndefined();
					expect(update).toHaveBeenLastCalledWith({
						...first,
						mutationId: mutationId ?? first.mutationId,
					});
				},
			),
			{
				seed: 20261213,
				numRuns: 16,
				examples: [
					['retry@example.com', 'secret', true, 'recovery-id'],
					['retry@example.com', 'secret', false, 'partial-id'],
					['retry@example.com', 'secret', false, undefined],
				],
			},
		);
	});

	it('preserves the original failure when recovery fails and signs out mismatched accounts', async () => {
		const cause = new Error('Original incomplete email change');
		functions.updateEmailAddress.mockRejectedValue(cause);
		const signIn = auth.signInWithEmailAndPassword;
		for (const wrongUser of [false, true]) {
			auth.reloadCurrentUser
				.mockResolvedValueOnce(mockUser)
				.mockRejectedValueOnce({ code: 'auth/user-token-expired' });
			signIn.mockResolvedValueOnce(credential(mockUser));
			if (wrongUser)
				signIn.mockResolvedValueOnce(
					credential({ ...mockUser, uid: 'another-account' }),
				);
			else
				signIn.mockRejectedValueOnce(new Error('Recovery unavailable'));
			const change = service.changeEmailAddress(
				'password',
				'next@example.com',
			);
			if (wrongUser)
				await expect(change).rejects.toMatchObject({ cause });
			else await expect(change).rejects.toBe(cause);
			expect(auth.signOut).toHaveBeenCalledTimes(Number(wrongUser));
		}
	});
	it('does not retry login when the change cannot be verified', async () => {
		const cause = new Error('Change not confirmed');
		functions.updateEmailAddress.mockRejectedValue(cause);
		for (const result of [
			mockUser,
			{ ...mockUser, uid: 'other' },
			null,
			undefined,
		]) {
			const reload =
				auth.reloadCurrentUser.mockResolvedValueOnce(mockUser);
			if (result === undefined)
				reload.mockRejectedValueOnce({
					code: 'auth/network-request-failed',
				});
			else reload.mockResolvedValueOnce(result);
			auth.signInWithEmailAndPassword.mockClear();
			await expect(
				service.changeEmailAddress('password', 'new@example.test'),
			).rejects.toBe(cause);
			expect(auth.signInWithEmailAndPassword).toHaveBeenCalledOnce();
			expect(service.emailChangeRecovery).toBeUndefined();
		}
	});

	it.each(['email', 'password'])('abandons the %s change if reload returns another account or signs out', async (kind) => {
		for (const current of [null, { ...mockUser, uid: 'next' }]) {
			auth.reloadCurrentUser.mockResolvedValueOnce(current);
			const change = kind === 'email'
				? service.changeEmailAddress('old-password', 'new@example.test')
				: service.changePassword('old-password', 'new-password');
			await expect(change).rejects.toThrow();
		}
		expect(auth.signInWithEmailAndPassword).not.toHaveBeenCalled();
		expect(auth.updatePassword).not.toHaveBeenCalled();
		expect(functions.updateEmailAddress).not.toHaveBeenCalled();
	});

	it.each(['email', 'owner'])('rejects %s authorization when the session changes during token refresh', async (kind) => {
		const token = deferred<string>();
		vi.mocked(mockUser.getIdToken).mockClear().mockReturnValueOnce(token.promise);
		const change = kind === 'email'
			? service.changeEmailAddress('old-password', 'new@example.test')
			: service.reauthenticate('old-password');
		await vi.waitFor(() => expect(mockUser.getIdToken).toHaveBeenCalledWith(true));
		auth.currentUser.mockReturnValue({ ...mockUser, uid: 'next' });
		token.resolve('token');
		await expect(change).rejects.toThrow();
		expect(functions.updateEmailAddress).not.toHaveBeenCalled();
		expect(auth.signOut).not.toHaveBeenCalled();
	});

	it('does not sign back into a previous account when an email change completes after an account switch', async () => {
		const saved = deferred<{ data: boolean }>();
		functions.updateEmailAddress.mockReturnValueOnce(saved.promise);
		const change = service.changeEmailAddress('old-password', 'new@example.test');
		await vi.waitFor(() => expect(functions.updateEmailAddress).toHaveBeenCalledOnce());
		auth.currentUser.mockReturnValue({ ...mockUser, uid: 'next' });
		saved.resolve({ data: true });
		await expect(change).rejects.toThrow();
		expect(auth.signInWithEmailAndPassword).toHaveBeenCalledOnce();
		expect(auth.signOut).not.toHaveBeenCalled();
	});

	it('waits for a fresh token before requesting an email change', async () => {
		const refresh = deferred<string>();
		vi.mocked(mockUser.getIdToken)
			.mockClear()
			.mockReturnValueOnce(refresh.promise);
		const change = service.changeEmailAddress(
			'password',
			'next@example.com',
		);
		await vi.waitFor(() =>
			expect(mockUser.getIdToken).toHaveBeenCalledWith(true),
		);
		expect(functions.updateEmailAddress).not.toHaveBeenCalled();
		refresh.resolve('fresh-token');
		await change;
		expect(functions.updateEmailAddress).toHaveBeenCalledWith(
			expect.objectContaining({
				emailAddress: 'next@example.com',
				mutationId: expect.any(String),
				expectedEmailAddress: mockUser.email,
			}),
		);
	});

	it('does not change email when token refresh fails and permits a password retry', async () => {
		vi.mocked(mockUser.getIdToken).mockRejectedValueOnce(
			new Error('token refresh failed'),
		);
		await expect(
			service.changeEmailAddress('password', 'next@example.com'),
		).rejects.toThrow('token refresh failed');
		expect(functions.updateEmailAddress).not.toHaveBeenCalled();
		await service.changeEmailAddress('password', 'next@example.com');
		expect(functions.updateEmailAddress).toHaveBeenCalledOnce();
	});
	it('signs out without reloading on request', async () => {
		auth.signOut.mockResolvedValue(undefined);
		await service.logout(false);
		expect(auth.signOut).toHaveBeenCalledOnce();
	});

	it('returns the current token even when invoked as a detached callback', async () => {
		const token = {
			claims: { roles: ['admin', 'checkin'] },
		} as unknown as IdTokenResult;
		auth.getCurrentUserToken.mockResolvedValue(token);
		const getToken = service.getCurrentUserToken;
		expect(await getToken()).toEqual(token);
		expect(auth.getCurrentUserToken).toHaveBeenCalledOnce();
	});

	it('clears every capability on sign-out and ignores late token results', async () => {
		const admin = {
			...mockUser,
			uid: 'admin-a',
			getIdTokenResult: vi.fn().mockResolvedValue({
				claims: { owner: true, roles: ['admin', 'checkin'] },
			}),
		} as unknown as User;
		authState$.next(admin);
		const access = TestBed.inject(StaffAccess);
		const grants = (): unknown[] => [
			service.currentUser()?.uid, access.roles(), access.isAdmin(), access.isOwner(),
			access.isCheckin(), access.hasRole('checkin'),
		];
		await firstValueFrom(access.claimsResolved$);
		expect(grants()).toEqual(['admin-a', ['admin', 'checkin'], true, true, true, true]);
		const token = deferred<unknown>();
		authState$.next({ ...mockUser, uid: 'pending-b', getIdTokenResult: () => token.promise } as unknown as User);
		expect(grants()).toEqual(['pending-b', [], false, false, false, false]);
		authState$.next(null);
		token.resolve({ claims: { owner: true, roles: ['admin'] } });
		await Promise.resolve();
		expect(grants()).toEqual([undefined, [], false, false, false, false]);
		expect(await firstValueFrom(access.claimsResolved$)).toBeNull();
	});
	it('recovers a failed token fetch for a later identity', async () => {
		const access = TestBed.inject(StaffAccess);
		authState$.next({
			...mockUser,
			getIdTokenResult: vi.fn().mockRejectedValue(new Error('offline')),
		} as unknown as User);
		expect(await firstValueFrom(access.claimsResolved$)).toBeNull();
		authState$.next({
			...mockUser,
			uid: 'b',
			getIdTokenResult: vi
				.fn()
				.mockResolvedValue({ claims: { roles: ['checkin'] } }),
		} as unknown as User);
		await firstValueFrom(access.claimsResolved$);
		expect(access.isCheckin()).toBe(true);
		expect(access.isAdmin()).toBe(false);
	});
	it('does not emit signed-out state while the SDK is still initializing', () => {
		TestBed.resetTestingModule();
		const initializing = new Subject<User | null>();
		TestBed.configureTestingModule({
			providers: [
				{
					provide: AuthWrapper,
					useValue: {
						authState: (): Observable<User | null> => initializing,
					},
				},
				{ provide: FunctionsWrapper, useValue: {} },
			],
		});
		const auth = TestBed.inject(StaffAccess);
		const values: unknown[] = [];
		const subscription = auth.claimsResolved$.subscribe((value) =>
			values.push(value),
		);
		expect(values).toEqual([]);
		initializing.next(null);
		expect(values).toEqual([null]);
		subscription.unsubscribe();
	});
});
