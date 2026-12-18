import { signal } from '@angular/core';
import { ModalController, AlertController, LoadingController } from '@santashop/core/ui';
import { deferred } from '../../../../../test-helpers/vitest';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import {
	AppStateService, AuthService,
	AnalyticsWrapper,
	ErrorHandlerService,
	FunctionsWrapper,
} from '@santashop/core/customer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../assets/i18n/en.json';
import es from '../../../assets/i18n/es.json';
import { SignUpPageService } from './sign-up.page.service';

describe('SignUpPageService', () => {
	const session = signal<{ uid: string } | null>(null);
	const accountCallable = vi.fn();
	const callableWrapper = vi.fn().mockReturnValue(accountCallable);
	const credential = { user: { uid: 'created' } };
	const login = vi.fn();
	const modalCreate = vi.fn();
	const enabled = signal(true);
	const analytics = { logEvent: vi.fn(), logEventWithParams: vi.fn() };
	const navigate = vi.fn().mockResolvedValue(true);
	const handleError = vi.fn();
	const loader = {
		message: '',
		present: vi.fn().mockResolvedValue(undefined),
		dismiss: vi.fn().mockResolvedValue(undefined),
	};
	const loadingCreate = vi.fn().mockResolvedValue(loader);
	const alert = {
		present: vi.fn().mockResolvedValue(undefined),
		onDidDismiss: vi.fn().mockResolvedValue({ role: 'sign-in' }),
	};
	const alertCreate = vi.fn().mockResolvedValue(alert);

	beforeEach(() => {
		vi.clearAllMocks();
		enabled.set(true);
		session.set(null);
		alertCreate.mockReset().mockResolvedValue(alert);
		accountCallable.mockReset().mockResolvedValue({ data: undefined });
		login.mockReset().mockResolvedValue(credential);
		navigate.mockReset().mockResolvedValue(true);
		loader.message = '';
		alert.onDidDismiss.mockReset().mockResolvedValue({ role: 'sign-in' });

		TestBed.configureTestingModule({
			providers: [
				{ provide: ModalController, useValue: { create: modalCreate } },
				{ provide: AppStateService, useValue: { createAccountEnabled: enabled } },
				SignUpPageService,
				{ provide: AnalyticsWrapper, useValue: analytics },
				{
					provide: AuthService,
					useValue: { session, login },
				},
				{
					provide: FunctionsWrapper,
					useValue: { callableWrapper },
				},
				{ provide: Router, useValue: { navigate } },
				{
					provide: LoadingController,
					useValue: { create: loadingCreate },
				},
				{
					provide: ErrorHandlerService,
					useValue: { handleError },
				},
				{
					provide: AlertController,
					useValue: { create: alertCreate },
				},
				provideTranslateService(),
			],
		});
	});

	function createService(): SignUpPageService {
		const translate = TestBed.inject(TranslateService);
		translate.setTranslation('en', en);
		translate.setTranslation('es', es);
		translate.use('es');
		const service = TestBed.inject(SignUpPageService);
		service.form.setValue({
			firstName: 'Holly',
			lastName: 'Jolly',
			emailAddress: 'holly@example.com',
			password: 'Password123!',
			zipCode: '80202',
			referredBy: 'Friend',
			legal: true,
			newsletter: true,
		});
		return service;
	}

	it.each(['account_exists', 'sign_in_failed'])(
		'offers recovery for %s without losing the supplied email',
		async (reason) => {
			const service = createService();
			const exists = reason === 'account_exists';
			const code = 'auth/network-request-failed';
			if (exists)
				accountCallable.mockRejectedValue({
					code: 'functions/already-exists',
				});
			else
				login.mockRejectedValue({
					code,
					message: 'The sign-in request failed.',
				});
			const header = exists
				? es.SIGNUP.ACCOUNT_EXISTS
				: es.SIGNUP.ACCOUNT_CREATED;
			const message = exists
				? es.SIGNUP.ACCOUNT_EXISTS_MESSAGE
				: es.SIGNUP.ACCOUNT_CREATED_MESSAGE;
			const buttons = expect.arrayContaining([
				expect.objectContaining({
					role: 'reset',
					text: es.FORGOTPASS.RESET_PASSWORD,
				}),
				expect.objectContaining({
					role: 'sign-in',
					text: es.COMMON.SIGN_IN,
				}),
			]);
			const events = analytics.logEventWithParams;
			const email = fc.stringMatching(/^[a-z]{1,16}@example\.com$/);
			await fc.assert(
				fc.asyncProperty(
					email,
					fc.constantFrom('reset', 'sign-in'),
					async (subHeader, mode) => {
						vi.clearAllMocks();
						service.form.patchValue({ emailAddress: subHeader });
						alert.onDidDismiss.mockResolvedValue({ role: mode });
						await service.onboardUser();
						expect(alertCreate).toHaveBeenCalledWith(
							expect.objectContaining({
								header,
								message,
								subHeader,
								buttons,
								backdropDismiss: false,
							}),
						);
						expect(alert.present).toHaveBeenCalledOnce();
						expect(navigate).toHaveBeenCalledWith(['/'], {
							queryParams: { mode },
						});
						expect(handleError).not.toHaveBeenCalled();
						expect(events).toHaveBeenCalledWith(
							'signup_recovery_shown',
							{ reason },
						);
						expect(events).toHaveBeenCalledWith(
							'signup_recovery_selected',
							{ action: mode === 'reset' ? 'reset' : 'sign_in' },
						);
						if (exists) expect(login).not.toHaveBeenCalled();
						else
							expect(events).toHaveBeenCalledWith(
								'workflow_action',
								{
									operation: 'signup_sign_in',
									outcome: 'failed',
									error_code: code,
								},
							);
					},
				),
				{
					seed: 20261213,
					numRuns: 10,
					examples: [
						['holly@example.com', 'reset'],
						['holly@example.com', 'sign-in'],
					],
				},
			);
		},
	);
	it.each(['signup', 'navigation'])(
		'reports unexpected %s failures without suggesting account recovery',
		async (stage) => {
			const service = createService();
			const error = { code: 'functions/internal', message: 'failed' };
			const destination = stage === 'signup' ? accountCallable : navigate;
			destination.mockRejectedValue(error);
			await service.onboardUser();
			if (stage === 'navigation')
				expect(login).toHaveBeenCalledWith({
					emailAddress: 'holly@example.com',
					password: 'Password123!',
				});
			else expect(login).not.toHaveBeenCalled();
			expect(handleError).toHaveBeenCalledWith(error);
			expect(alertCreate).not.toHaveBeenCalled();
			expect(loader.dismiss).toHaveBeenCalled();
		},
	);

	it('presents neutral recovery guidance for an App Check rejection', async () => {
		const service = createService();
		const error = {
			code: 'functions/unauthenticated',
			message: 'The request was missing a valid App Check token.',
		};
		accountCallable.mockRejectedValue(error);

		await service.onboardUser();

		expect(handleError).toHaveBeenCalledWith(
			{
				...error,
				details: es.SIGNUP.VERIFICATION_FAILED_MESSAGE,
			},
			es.SIGNUP.VERIFICATION_FAILED,
		);
		expect(alertCreate).not.toHaveBeenCalled();
		expect(service.form.controls.emailAddress.value).toBe(
			'holly@example.com',
		);
	});

	it('navigates only once after the sign-in completes when the session observer fires first', async () => {
		const service = createService();
		const signedIn = deferred();
		login.mockImplementationOnce(() => {
			session.set({ uid: 'created' });
			return signedIn.promise.then(() => credential);
		});
		const pending = service.onboardUser();
		await vi.waitFor(() => expect(login).toHaveBeenCalledOnce());
		TestBed.tick();
		expect(navigate).not.toHaveBeenCalled();
		signedIn.resolve();
		await pending;
		expect(navigate).toHaveBeenCalledOnce();
	});

	it('navigates once when the sign-in result arrives before the session', async () => {
		const service = createService();
		await service.onboardUser();
		session.set(credential.user);
		TestBed.tick();
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['pre-registration/overview']);
	});

	it('stops a pending sign-up confirmation when a different account signs in', async () => {
		const service = createService();
		alert.onDidDismiss.mockResolvedValueOnce({ role: 'confirm' });
		const pending = service.onCreateAccount();
		session.set({ uid: 'existing-user' });
		await pending;
		TestBed.tick();
		expect(accountCallable).not.toHaveBeenCalled();
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['/pre-registration/overview']);
	});

	it('redirects an existing session and ignores another sign-in after leaving the page', () => {
		session.set({ uid: 'existing-user' });
		createService();
		TestBed.tick();
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['/pre-registration/overview']);
		TestBed.resetTestingModule();
		session.set({ uid: 'another-user' });
		TestBed.tick();
		expect(navigate).toHaveBeenCalledOnce();
	});

	it.each([
		['en', en],
		['es', es],
	] as const)(
		'shows both translated progress phases in %s while each operation is pending',
		async (language, catalog) => {
			const service = createService();
			TestBed.inject(TranslateService).use(language);
			const create = deferred();
			const signIn = deferred();
			accountCallable.mockReturnValue(create.promise);
			login.mockReturnValue(signIn.promise.then(() => credential));
			const pending = service.onboardUser();
			await vi.waitFor(() => expect(accountCallable).toHaveBeenCalled());
			expect(loadingCreate).toHaveBeenCalledWith({
				message: catalog.SIGNUP.CREATING_ACCOUNT,
			});
			expect(login).not.toHaveBeenCalled();
			expect(analytics.logEvent).not.toHaveBeenCalledWith(
				'account_created',
			);
			expect(analytics.logEventWithParams).toHaveBeenCalledWith(
				'workflow_action',
				{ operation: 'create_account', outcome: 'attempted' },
			);
			create.resolve();
			await vi.waitFor(() => expect(login).toHaveBeenCalled());
			expect(loader.message).toBe(catalog.SIGNUP.SIGNING_IN);
			expect(analytics.logEvent).toHaveBeenCalledWith('account_created');
			expect(analytics.logEventWithParams).not.toHaveBeenCalledWith(
				'workflow_action',
				{ operation: 'signup_sign_in', outcome: 'succeeded' },
			);
			expect(loader.dismiss).not.toHaveBeenCalled();
			signIn.resolve();
			await pending;
			expect(loader.dismiss).toHaveBeenCalled();
		},
	);
	it('enforces length and passes the exact password to both signup and sign-in', async () => {
		const service = createService();
		const passwords = fc.stringMatching(/^[a-zA-Z0-9 -]{1,44}$/);
		await fc.assert(
			fc.asyncProperty(passwords, async (password) => {
				service.form.patchValue({ password });
				const valid = password.length >= 8 && password.length <= 40;
				expect(service.form.valid).toBe(valid);
				if (!valid) return;
				vi.clearAllMocks();
				await service.onboardUser();
				expect(callableWrapper).toHaveBeenCalledWith('newAccount');
				const emailAddress = 'holly@example.com';
				expect(accountCallable).toHaveBeenCalledWith(
					expect.objectContaining({
						emailAddress,
						referredBy: 'Friend',
						password,
						password2: password,
					}),
				);
				expect(login).toHaveBeenCalledWith({ emailAddress, password });
				expect(navigate).toHaveBeenCalledWith([
					'pre-registration/overview',
				]);
				expect(loader.present).toHaveBeenCalledOnce();
				expect(loader.dismiss).toHaveBeenCalledOnce();
			}),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					[' winter-pass-2026'],
					['winter-pass-2026 '],
					[' winter-pass-2026 '],
					['winter pass 2026'],
					['a'.repeat(7)],
					['a'.repeat(8)],
					['a'.repeat(40)],
					['a'.repeat(41)],
				],
			},
		);
	});
	it('retains one signup request after a lost response and blocks concurrent submissions', async () => {
		const service = createService();
		const response = deferred();
		accountCallable.mockReturnValueOnce(response.promise);
		const first = service.onboardUser();
		await service.onboardUser();
		await vi.waitFor(() => expect(accountCallable).toHaveBeenCalledOnce());
		const original = accountCallable.mock.calls[0][0];
		response.reject(new Error('Lost response'));
		await first;
		await service.onboardUser();
		expect(accountCallable.mock.calls[1][0].mutationId).toBe(
			original.mutationId,
		);
		service.form.controls.firstName.setValue('Changed');
		await service.onboardUser();
		expect(accountCallable.mock.calls[2][0].mutationId).not.toBe(
			original.mutationId,
		);
	});

	it('logs one signup start and honors a closure during confirmation', async () => {
		const service = createService();
		expect(analytics.logEvent).toHaveBeenCalledExactlyOnceWith('sign_up_started');
		alert.onDidDismiss.mockImplementationOnce(async () => {
			enabled.set(false);
			return { role: 'confirm' };
		});
		await service.onCreateAccount();
		await service.onCreateAccount();
		expect(alertCreate).toHaveBeenCalledOnce();
		expect(accountCallable).not.toHaveBeenCalled();
		expect(service.submitting()).toBe(false);
	});

	it('changes the prior referral only when a non-empty choice is confirmed', async () => {
		const service = createService();
		const answer = service.form.controls.referredBy;
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.string(),
				async (confirm, data) => {
					answer.reset('Friend');
					const result = {
						role: confirm ? 'confirm' : 'cancel',
						data,
					};
					modalCreate.mockResolvedValue({
						present: vi.fn(),
						onDidDismiss: vi.fn().mockResolvedValue(result),
					});
					await service.showReferralModal();
					const changed = confirm && data.length > 0;
					expect(answer.value).toBe(changed ? data : 'Friend');
					expect(answer.touched).toBe(changed);
				},
			),
			{
				seed: 20261213,
				numRuns: 15,
				examples: [
					[false, ''],
					[true, ''],
					[true, 'School'],
				],
			},
		);
	});

	it('requires confirmation of the address that will be submitted, even during rapid retries', async () => {
		const service = createService();
		const email = service.form.controls.emailAddress;
		email.setValue('first@example.test');
		alertCreate.mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: async () => {
				email.setValue('corrected@example.test');
				return { role: 'confirm' };
			},
		});
		await Promise.all([service.onCreateAccount(), service.onCreateAccount()]);
		expect(accountCallable).not.toHaveBeenCalled();
		expect(alertCreate).toHaveBeenCalledOnce();
		await service.onCreateAccount();
		expect(alertCreate).toHaveBeenLastCalledWith(expect.objectContaining({ subHeader: email.value }));
		expect(accountCallable).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ emailAddress: 'corrected@example.test' }));
	});

	it('only onboards and records confirmation for a supplied email and explicit confirmation', async () => {
		const service = createService();
		const { logEvent: event, logEventWithParams: params } = analytics;
		const role = fc.oneof(
			fc.constant('confirm'),
			fc.option(fc.string(), { nil: undefined }),
		);
		await fc.assert(
			fc.asyncProperty(
				fc.oneof(fc.nat().map(n => 'shopper' + n + '@example.test'), fc.constant('')),
				role,
				async (email, action) => {
					vi.clearAllMocks();
					const present = vi.fn();
					alertCreate.mockResolvedValue({
						present,
						onDidDismiss: vi
							.fn()
							.mockResolvedValue({ role: action }),
					});
					service.form.controls.emailAddress.setValue(email);
					await service.onCreateAccount();
					const confirmed = !!email && action === 'confirm';
					expect(accountCallable).toHaveBeenCalledTimes(confirmed ? 1 : 0);
					expect(present).toHaveBeenCalledTimes(email ? 1 : 0);
					if (!email) expect(alertCreate).not.toHaveBeenCalled();
					else
						expect(alertCreate).toHaveBeenCalledWith(
							expect.objectContaining({ subHeader: email }),
						);
					if (confirmed)
						expect(event).toHaveBeenCalledWith('confirmed_email');
					else {
						expect(event).not.toHaveBeenCalledWith(
							'confirmed_email',
						);
						if (email)
							expect(params).toHaveBeenCalledWith(
								'email_confirmation_dialog',
								{ outcome: 'dismissed' },
							);
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 25,
				examples: [
					['', 'confirm'],
					['parent@example.com', 'confirm'],
					['private@example.com', 'cancel'],
					['private@example.com', 'backdrop'],
					['private@example.com', undefined],
				],
			},
		);
	});

	it('updates a custom referral label in place without changing the signup answer', () => {
		const service = createService();
		const answer = service.form.controls.referredBy;
		expect(service.referral()).toBe('Friend');
		answer.setValue('Other:Neighbor');
		expect(service.referral()).toBe('Otro: Neighbor');
		TestBed.inject(TranslateService).use('en');
		expect(service.referral()).toBe('Other: Neighbor');
		expect(answer.value).toBe('Other:Neighbor');
		answer.reset();
		expect(service.referral()).toBe('');
	});

	it('records the legal document requested and opens it once', async () => {
		const service = createService();
		const log = analytics.logEvent;
		const present = vi.fn();
		modalCreate.mockResolvedValue({ present });
		await service.showLegalDocument('privacy');
		expect(present).toHaveBeenCalledOnce();
		await service.showLegalDocument('terms');
		expect(present).toHaveBeenCalledTimes(2);
		expect(log).toHaveBeenCalledWith('viewed_privacypolicy');
		expect(log).toHaveBeenCalledWith('viewed_termsofservice');
	});
});
