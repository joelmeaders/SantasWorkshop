import * as fc from 'fast-check';
import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { AnalyticsWrapper, AppStateService } from '@santashop/core/customer';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../assets/i18n/en.json';
import es from '../../../assets/i18n/es.json';
import {
	createAppStateServiceMock,
	createModalControllerMock,
	provideCustomerAnalyticsMock,
} from '../../../test-helpers';
import { newOnboardUserForm } from './sign-up.form';
import { SignUpPage } from './sign-up.page';
import { SignUpPageService } from './sign-up.page.service';

describe('SignUpPage', () => {
	let component: SignUpPage;
	const onboard = vi.fn();
	let translate: TranslateService;
	let modals: ReturnType<typeof createModalControllerMock>;

	const alerts = { create: vi.fn() };

	beforeEach(() => {
		vi.clearAllMocks();
		modals = createModalControllerMock();

		TestBed.configureTestingModule({
			providers: [
				SignUpPage,
				{
					provide: ChangeDetectorRef,
					useValue: { markForCheck: vi.fn() },
				},
				{
					provide: SignUpPageService,
					useValue: {
						form: newOnboardUserForm(),
						onboardUser: onboard,
					},
				},
				provideTranslateService(),
				provideCustomerAnalyticsMock(),

				{ provide: AlertController, useValue: alerts },
				{ provide: ModalController, useValue: modals },
				{
					provide: AppStateService,
					useFactory: createAppStateServiceMock,
				},
			],
		});

		translate = TestBed.inject(TranslateService);
		translate.setTranslation('en', en);
		translate.setTranslation('es', es);
		translate.use('en');
		component = TestBed.inject(SignUpPage);
	});
	it('records one signup start per visit', () => {
		const log = vi.spyOn(TestBed.inject(AnalyticsWrapper), 'logEvent');
		vi.useFakeTimers();
		try {
			component.ionViewWillEnter();
			vi.advanceTimersByTime(500);
			expect(log).toHaveBeenCalledExactlyOnceWith('sign_up_started');
		} finally {
			vi.useRealTimers();
		}
	});

	it('changes the prior referral only when a non-empty choice is confirmed', async () => {
		const answer = component.form.controls.referredBy;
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
					modals.create.mockResolvedValue({
						present: vi.fn(),
						onDidDismiss: vi.fn().mockResolvedValue(result),
					} as never);
					await component.showReferralModal();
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
		const email = component.form.controls.emailAddress;
		email.setValue('first@example.test');
		alerts.create.mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: async () => {
				email.setValue('corrected@example.test');
				return { role: 'confirm' };
			},
		});
		await Promise.all([component.onCreateAccount(), component.onCreateAccount()]);
		expect(onboard).not.toHaveBeenCalled();
		expect(alerts.create).toHaveBeenCalledOnce();
		await component.onCreateAccount();
		expect(alerts.create).toHaveBeenLastCalledWith(expect.objectContaining({ subHeader: email.value }));
		expect(onboard).toHaveBeenCalledOnce();
	});

	it('only onboards and records confirmation for a supplied email and explicit confirmation', async () => {
		const analytics = TestBed.inject(AnalyticsWrapper);
		const event = vi.spyOn(analytics, 'logEvent');
		const params = vi.spyOn(analytics, 'logEventWithParams');
		const role = fc.oneof(
			fc.constant('confirm'),
			fc.option(fc.string(), { nil: undefined }),
		);
		await fc.assert(
			fc.asyncProperty(
				fc.oneof(fc.emailAddress(), fc.constant('')),
				role,
				async (email, action) => {
					vi.clearAllMocks();
					const present = vi.fn();
					alerts.create.mockResolvedValue({
						present,
						onDidDismiss: vi
							.fn()
							.mockResolvedValue({ role: action }),
					} as never);
					component.form.controls.emailAddress.setValue(email);
					await component.onCreateAccount();
					const confirmed = !!email && action === 'confirm';
					expect(onboard).toHaveBeenCalledTimes(confirmed ? 1 : 0);
					expect(present).toHaveBeenCalledTimes(email ? 1 : 0);
					if (!email) expect(alerts.create).not.toHaveBeenCalled();
					else
						expect(alerts.create).toHaveBeenCalledWith(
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

	it.each([
		['en', 'Other'],
		['es', 'Otro'],
	])('localizes Other without changing the answer in %s', (lang, label) => {
		translate.use(lang);
		expect(component.displayReferral('Other: Neighbor')).toBe(
			label + ':  Neighbor',
		);
		expect(component.displayReferral(undefined)).toBe('');
		expect(component.displayReferral('Friend')).toBe('Friend');
	});

	it('records the legal document requested and opens it once', async () => {
		const log = vi.spyOn(TestBed.inject(AnalyticsWrapper), 'logEvent');
		const present = vi.fn();
		modals.create.mockResolvedValue({ present } as never);
		await component.showLegalDocument('privacy');
		expect(present).toHaveBeenCalledOnce();
		await component.showLegalDocument('terms');
		expect(present).toHaveBeenCalledTimes(2);
		expect(log).toHaveBeenCalledWith('viewed_privacypolicy');
		expect(log).toHaveBeenCalledWith('viewed_termsofservice');
	});
});
