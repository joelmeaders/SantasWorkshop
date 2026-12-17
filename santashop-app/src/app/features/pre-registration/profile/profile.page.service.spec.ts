import { AlertController, LoadingController } from '@santashop/core/ui';
import { deferred } from '../../../../../../test-helpers/vitest';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import {
	AnalyticsWrapper,
	AuthService,
	AuthWrapper,
	ErrorHandlerService,
	FireRepoLite,
	FunctionsWrapper,
} from '@santashop/core';
import type { User } from '@santashop/models';
import { BehaviorSubject, Subject, of } from 'rxjs';
import type { User as FirebaseUser, UserCredential } from 'firebase/auth';
import { ShopperSession } from '../shopper-session';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePageService } from './profile.page.service';

describe('ProfilePageService', () => {
	const currentUser$ = new Subject<{ uid: string } | null>();
	const auth = {
		currentUser$,
		refreshCurrentUser: vi.fn(),
		changeEmailAddress: vi.fn(),
		changePassword: vi.fn(),
	};
	const read = vi.fn();
	const collection = vi.fn();
	const functions = { changeAccountInformation: vi.fn() };
	const errors = { handleError: vi.fn() };
	const alert = { create: vi.fn() };
	const loading = { create: vi.fn() };
	const router = { navigate: vi.fn() };
	const analytics = { logEvent: vi.fn() };

	const profile = {
		uid: 'customer-1',
		firstName: 'Holly',
		lastName: 'Jolly',
		zipCode: '80202',
	};
	const present = vi.fn();
	beforeEach(() => {
		vi.resetAllMocks();
		collection.mockReturnValue({ read });
		read.mockReturnValue(of(profile));
		alert.create.mockResolvedValue({
			present,
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'ok' }),
		});
		auth.refreshCurrentUser.mockResolvedValue(null);
		TestBed.configureTestingModule({
			providers: [
				ShopperSession, ProfilePageService,
				{ provide: AuthService, useValue: auth },
				{ provide: FireRepoLite, useValue: { collection } },
				{ provide: FunctionsWrapper, useValue: functions },
				{ provide: ErrorHandlerService, useValue: errors },
				{ provide: AlertController, useValue: alert },
				{ provide: LoadingController, useValue: loading },
				{ provide: Router, useValue: router },
				{
					provide: TranslateService,
					useValue: { instant: (): string => 'translated' },
				},
				{ provide: AnalyticsWrapper, useValue: analytics },
			],
		});
	});

	it('ignores signed-out auth emissions and loads the next authenticated profile', () => {
		const service = TestBed.inject(ProfilePageService);

		expect(() => currentUser$.next(null)).not.toThrow();
		expect(collection).not.toHaveBeenCalled();

		currentUser$.next(profile);
		expect(read).toHaveBeenCalledWith(profile.uid);
		const { firstName, lastName, zipCode } = profile;
		expect(service.userProfile()).toMatchObject(profile);
		expect(service.profileForm.value).toEqual({
			firstName,
			lastName,
			zipCode,
		});
	});

	it('saves the profile as entered and closes the loader even on failure', async () => {
		const service = TestBed.inject(ProfilePageService);
		currentUser$.next(profile);
		const dismiss = vi.fn().mockResolvedValue(undefined);
		loading.create.mockResolvedValue({ present, dismiss });
		const save = functions.changeAccountInformation;
		const name = fc.stringMatching(/^[A-Za-z]{2,25}$/);
		const changes = fc.record({
			firstName: name,
			lastName: name,
			zipCode: fc.stringMatching(/^[0-9]{5}$/),
		});
		await fc.assert(
			fc.asyncProperty(changes, fc.boolean(), async (info, fail) => {
				vi.clearAllMocks();
				const error = new Error('offline');
				if (fail) save.mockRejectedValueOnce(error);
				service.profileForm.setValue(info);
				await service.panels[0].save();
				expect(save).toHaveBeenCalledExactlyOnceWith(info);
				expect(dismiss).toHaveBeenCalledOnce();
				if (fail) {
					expect(errors.handleError).toHaveBeenCalledWith(error);
					expect(router.navigate).not.toHaveBeenCalled();
					return;
				}
				expect(service.userProfile()).toMatchObject(info);
				expect(auth.refreshCurrentUser).toHaveBeenCalledOnce();
				expect(analytics.logEvent).toHaveBeenCalledWith(
					'profile_update_info',
				);
				expect(router.navigate).toHaveBeenCalledWith([
					'/pre-registration/profile',
				]);
			}),
			{ seed: 20261213, numRuns: 14 },
		);
	});

	it('prevents a second submission across the three account forms while a change is pending', async () => {
		const service = TestBed.inject(ProfilePageService);
		currentUser$.next(profile);
		const saved = deferred();
		auth.changePassword.mockReturnValueOnce(saved.promise);
		loading.create.mockResolvedValue({ present, dismiss: vi.fn().mockResolvedValue(true) });
		service.changePasswordForm.setValue({ oldPassword: 'previous-password', newPassword: 'new-password' });
		service.changeEmailForm.setValue({ emailAddress: 'other@example.test', password: 'previous-password' });
		const request = service.panels[2].save();
		await Promise.all([service.changePassword(), service.changeEmailAddress(), service.updatePublicProfile()]);
		expect(auth.changePassword).toHaveBeenCalledOnce();
		expect(auth.changeEmailAddress).not.toHaveBeenCalled();
		expect(functions.changeAccountInformation).not.toHaveBeenCalled();
		saved.resolve();
		await request;
		await service.changeEmailAddress();
		expect(auth.changeEmailAddress).toHaveBeenCalledOnce();
	});

	it('never sends invalid contact details or saves them for a new account while the loader opens', async () => {
		const service = TestBed.inject(ProfilePageService);
		currentUser$.next(profile);
		const dismiss = vi.fn().mockResolvedValue(true);
		loading.create.mockResolvedValue({ present, dismiss });
		service.profileForm.controls.zipCode.setValue('12');
		await service.updatePublicProfile();
		expect(loading.create).not.toHaveBeenCalled();
		service.profileForm.controls.zipCode.setValue('80203');
		const request = service.updatePublicProfile();
		currentUser$.next({ uid: 'someone-else' });
		await request;
		expect(dismiss).toHaveBeenCalledOnce();
		expect(functions.changeAccountInformation).not.toHaveBeenCalled();
		expect(auth.refreshCurrentUser).not.toHaveBeenCalled();
		expect(router.navigate).not.toHaveBeenCalled();
	});

	it.each(['success', 'failure'])('keeps a prior email %s out of the new account', async (result) => {
		const service = TestBed.inject(ProfilePageService);
		currentUser$.next(profile);
		const saved = deferred();
		auth.changeEmailAddress.mockReturnValueOnce(saved.promise);
		service.changeEmailForm.setValue({ emailAddress: 'other@example.test', password: 'secret-pass' });
		const request = service.panels[1].save();
		currentUser$.next({ uid: 'someone-else' });
		service.changeEmailForm.controls.emailAddress.setValue('next@example.test');
		if (result === 'success') saved.resolve();
		else saved.reject(new Error('This address belongs to another customer'));
		await request;
		expect(service.changeEmailForm.controls.emailAddress.value).toBe('next@example.test');
		expect(alert.create).not.toHaveBeenCalled();
		expect(errors.handleError).not.toHaveBeenCalled();
		expect(router.navigate).not.toHaveBeenCalled();
	});

	it('presents the email and password completion confirmations', async (): Promise<void> => {
		const service = TestBed.inject(ProfilePageService);

		await expect(service.emailChangedAlert()).resolves.toEqual({
			role: 'ok',
		});
		await expect(service.passwordChangedAlert()).resolves.toEqual({
			role: 'ok',
		});

		expect(alert.create).toHaveBeenCalledTimes(2);
		expect(present).toHaveBeenCalledTimes(2);
	});

	it('accepts 8–40 characters for new and reauthentication passwords and sends them unchanged', async () => {
		const service = TestBed.inject(ProfilePageService);
		const emailAddress = 'new@example.com';
		const oldPassword = 'previous-secret';
		const email = service.changeEmailForm;
		const passwordForm = service.changePasswordForm;
		await fc.assert(
			fc.asyncProperty(fc.string({ maxLength: 48 }), async (password) => {
				vi.clearAllMocks();
				email.reset({ emailAddress, password });
				passwordForm.reset({ oldPassword, newPassword: password });
				await service.changeEmailAddress();
				await service.changePassword();
				if (password.length < 8 || password.length > 40) {
					expect(auth.changePassword).not.toHaveBeenCalled();
					expect(auth.changeEmailAddress).not.toHaveBeenCalled();
					expect(alert.create).not.toHaveBeenCalled();
					expect(router.navigate).not.toHaveBeenCalled();
					expect(email.controls.password.touched).toBe(true);
					expect(passwordForm.controls.newPassword.touched).toBe(
						true,
					);
					return;
				}
				expect(auth.changeEmailAddress).toHaveBeenCalledExactlyOnceWith(
					password,
					emailAddress,
				);
				expect(auth.changePassword).toHaveBeenCalledExactlyOnceWith(
					oldPassword,
					password,
				);
				expect(router.navigate.mock.calls).toEqual(
					Array(2).fill([['/pre-registration/profile']]),
				);
				expect(present).toHaveBeenCalledTimes(2);
				expect(passwordForm.controls.newPassword.value).toBeFalsy();
			}),
			{
				seed: 20261213,
				numRuns: 22,
				examples: [0, 7, 8, 40, 41].map(
					(n) => ['x'.repeat(n)] as [string],
				),
			},
		);
	});

	it('keeps the email editor available when an incomplete change needs a retry', async () => {
		const service = TestBed.inject(ProfilePageService);
		service.changeEmailForm.setValue({
			emailAddress: 'next@example.com',
			password: 'current-secret',
		});
		const error = new Error(
			'Your sign-in email changed. Save the same email again.',
		);
		auth.changeEmailAddress.mockRejectedValueOnce(error);
		await service.changeEmailAddress();
		expect(errors.handleError).toHaveBeenCalledWith(error);
		expect(service.changeEmailForm.value.emailAddress).toBe(
			'next@example.com',
		);
		expect(router.navigate).not.toHaveBeenCalled();
	});

	it.each(['retry', 'sign-out', 'account-switch'])(
		'restores the real shell and profile editor after token invalidation, then handles %s',
		async (nextAction) => {
			const original = {
				uid: 'recover-ui',
				email: 'before@example.test',
				getIdToken: vi.fn().mockResolvedValue('token'),
			} as unknown as FirebaseUser;
			const updated = {
				...original,
				email: 'after@example.test',
			};
			let sdkUser: FirebaseUser | null = original;
			const identities = new BehaviorSubject<FirebaseUser | null>(
				original,
			);
			let reloads = 0;
			const wrapper = {
				authState: (): BehaviorSubject<FirebaseUser | null> =>
					identities,
				currentUser: (): FirebaseUser | null => sdkUser,
				reloadCurrentUser: async (): Promise<FirebaseUser | null> => {
					if (++reloads === 2) {
						sdkUser = null;
						identities.next(null);
						throw { code: 'auth/user-token-expired' };
					}
					return sdkUser;
				},
				signInWithEmailAndPassword: async (
					email: string,
				): Promise<UserCredential> => {
					sdkUser = email === updated.email ? updated : original;
					identities.next(sdkUser);
					return { user: sdkUser } as UserCredential;
				},
			};
			const callable = vi
				.fn()
				.mockRejectedValueOnce(new Error('Lost committed response'))
				.mockResolvedValue({ data: true });
			const navigateByUrl = vi.fn().mockResolvedValue(true);
			TestBed.overrideProvider(AuthWrapper, { useValue: wrapper });
			TestBed.overrideProvider(AuthService, {
				useFactory: () => new AuthService(),
			});
			TestBed.overrideProvider(FunctionsWrapper, {
				useValue: { updateEmailAddress: callable },
			});
			TestBed.overrideProvider(Router, {
				useValue: { navigate: router.navigate, navigateByUrl },
			});

			const shell = TestBed.inject(ShopperSession);
			const service = TestBed.inject(ProfilePageService);
			service.changeEmailForm.setValue({
				emailAddress: updated.email,
				password: 'test-password',
			});
			await service.changeEmailAddress();
			expect(shell.sessionActive()).toBe(true);
			expect(service.changeEmailForm.controls.emailAddress.value).toBe(
				updated.email,
			);
			expect(service.changeEmailForm.controls.password.value).toBeFalsy();
			expect(navigateByUrl).toHaveBeenLastCalledWith(
				'/pre-registration/profile',
				expect.any(Object),
			);
			if (nextAction !== 'retry') {
				sdkUser =
					nextAction === 'sign-out'
						? null
						: { ...original, uid: 'another-account' };
				identities.next(sdkUser);
				expect(shell.sessionActive()).toBe(false);
				expect(
					service.changeEmailForm.controls.emailAddress.value,
				).toBeNull();
				expect(service.recoveringEmail()).toBe(false);
				sdkUser = original;
				identities.next(original);
				expect(shell.sessionActive()).toBe(false);
				expect(
					service.changeEmailForm.controls.emailAddress.value,
				).toBeNull();
				return;
			}
			service.changeEmailForm.controls.password.setValue('test-password');
			await service.changeEmailAddress();
			expect(callable).toHaveBeenCalledTimes(2);
			expect(callable.mock.calls[1]).toEqual(callable.mock.calls[0]);
			sdkUser = null;
			identities.next(null);
			expect(shell.sessionActive()).toBe(false);
			expect(
				service.changeEmailForm.controls.emailAddress.value,
			).toBeNull();
		},
	);

	it('clears profile and password forms and ignores a late prior-account read', () => {
		const first = new Subject<User | undefined>();
		const second = new Subject<User | undefined>();
		read.mockReturnValueOnce(first).mockReturnValue(second);
		const service = TestBed.inject(ProfilePageService);
		currentUser$.next({ uid: 'a' });
		first.next({
			firstName: 'Account A',
			lastName: 'Private',
			zipCode: '80202',
		} as User);
		service.changePasswordForm.patchValue({
			oldPassword: 'private-password',
		});
		currentUser$.next({ uid: 'b' });
		expect(service.userProfile()).toBeUndefined();
		expect(service.profileForm.value.firstName).toBeNull();
		expect(service.changePasswordForm.value.oldPassword).toBeNull();
		expect(first.observed).toBe(false);
		first.next({ firstName: 'Late A' } as User);
		second.next({ firstName: 'Account B' } as User);
		expect(service.userProfile()?.firstName).toBe('Account B');
		second.next({ ...profile, firstName: 'Updated', lastName: 'Family' } as User);
		expect(service.userProfile()).toMatchObject({ firstName: 'Updated', lastName: 'Family' });
		currentUser$.next(null);
		expect(service.userProfile()).toBeUndefined();
		expect(second.observed).toBe(false);
	});
});
