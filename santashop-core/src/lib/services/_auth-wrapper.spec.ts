import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import type { User } from 'firebase/auth';
import * as firebaseAuth from 'firebase/auth';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIREBASE_AUTH } from '../tokens';
import { AuthWrapper } from './_auth-wrapper';

const sdk = vi.mocked(firebaseAuth);
const options = { seed: 20261213, numRuns: 20 };
describe('AuthWrapper', () => {
	let service: AuthWrapper;
	const auth = {
		authStateReady: vi.fn().mockResolvedValue(undefined),
		currentUser: null as User | null,
		signOut: vi.fn(),
	};
	beforeEach(() => {
		vi.clearAllMocks();
		auth.currentUser = null;
		TestBed.configureTestingModule({
			providers: [{ provide: FIREBASE_AUTH, useValue: auth }],
		});
		service = TestBed.inject(AuthWrapper);
	});
	it('forwards every identity until cancellation or failure and releases the listener once', async () => {
		const check = fc.asyncProperty(
			fc.array(fc.option(fc.uuid()), { maxLength: 12 }),
			fc.boolean(),
			async (ids, failed) => {
				const stop = vi.fn(),
					next = vi.fn(),
					error = vi.fn();
				const users = ids.map((uid) => (uid === null ? null : { uid } as User));
				const failure = new Error('auth failed');
				sdk.onAuthStateChanged.mockImplementationOnce(
					(_, emit, reject) => {
						const nextUser = typeof emit === 'function' ? emit : emit.next.bind(emit);
						for (const user of users) nextUser(user);
						if (failed) reject?.(failure);
						return stop;
					},
				);
				const ready = Promise.resolve();
				auth.authStateReady.mockReturnValueOnce(ready);
				const live = service.authState().subscribe({ next, error });
				expect(auth.authStateReady).toHaveBeenCalled();
				await ready;
				expect(next.mock.calls.map(([user]) => user)).toEqual(users);
				if (failed)
					expect(error).toHaveBeenCalledExactlyOnceWith(failure);
				else expect(error).not.toHaveBeenCalled();
				expect(stop).toHaveBeenCalledTimes(failed ? 1 : 0);
				live.unsubscribe();
				expect(stop).toHaveBeenCalledOnce();
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				[['staff', null], false],
				[[], true],
			],
		});
	});
	it('reads fresh claims and returns the identity left after reload, including sign-out', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			fc.boolean(),
			async (uid, signOut) => {
				auth.currentUser = null;
				expect(await service.getCurrentUserToken()).toBeNull();
				expect(await service.reloadCurrentUser()).toBeNull();
				const refreshed = signOut ? null : ({ uid } as User);
				const token = { claims: { uid } };
				const reload = vi.fn(async () => {
					auth.currentUser = refreshed;
				});
				const user = {
					uid,
					reload,
					getIdTokenResult: async () => token,
				} as unknown as User;
				auth.currentUser = user;
				expect(service.currentUser()).toBe(user);
				expect(await service.getCurrentUserToken()).toBe(token);
				expect(await service.reloadCurrentUser()).toBe(refreshed);
				expect(reload).toHaveBeenCalledOnce();
			},
		);
		await fc.assert(check, options);
	});
	it('uses the active email and password and rejects missing addresses before credential exchange', async () => {
		const check = fc.asyncProperty(
			fc.emailAddress(),
			fc.string(),
			async (email, password) => {
				const user = { email } as User;
				const credential = {} as firebaseAuth.EmailAuthCredential,
					result = { user } as firebaseAuth.UserCredential;
				vi.clearAllMocks();
				await expect(
					service.reauthenticateWithPassword(
						{ email: null } as User,
						password,
					),
				).rejects.toThrow('does not have an email address');
				expect(sdk.reauthenticateWithCredential).not.toHaveBeenCalled();
				sdk.signInWithEmailAndPassword.mockResolvedValue(result);
				expect(
					await service.signInWithEmailAndPassword(email, password),
				).toBe(result);
				expect(sdk.signInWithEmailAndPassword).toHaveBeenCalledWith(
					auth,
					email,
					password,
				);
				vi.mocked(sdk.EmailAuthProvider.credential).mockReturnValue(credential);
				sdk.reauthenticateWithCredential.mockResolvedValue(result);
				expect(
					await service.reauthenticateWithPassword(user, password),
				).toBe(result);
				expect(
					sdk.EmailAuthProvider.credential,
				).toHaveBeenCalledExactlyOnceWith(email, password);
				expect(
					sdk.reauthenticateWithCredential,
				).toHaveBeenCalledExactlyOnceWith(user, credential);
				await service.updatePassword(user, password);
				expect(sdk.updatePassword).toHaveBeenCalledWith(user, password);
				await service.signOut();
				expect(auth.signOut).toHaveBeenCalledOnce();
			},
		);
		await fc.assert(check, options);
	});
});
