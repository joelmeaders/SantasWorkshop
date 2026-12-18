import { of } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { AlertController, ModalController } from '@santashop/core/ui';
import { AnalyticsWrapper, AppStateService } from '@santashop/core/customer';
import { createDefaultPublicParameters } from '@santashop/models';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperationalNoticeComponent, type OperationalNoticeMode } from '../../features/operational-notice/operational-notice.component';
import { CustomerLanguageService } from './customer-language.service';
import { ApplicationService } from './application.service';

describe('Customer application startup and notices', () => {
	const activeLanguage = signal('en');
	const globalAlert = signal(createDefaultPublicParameters().globalAlert);
	const operationalNotice = signal<OperationalNoticeMode | undefined>(undefined);
	const alerts = { create: vi.fn() };
	const modals = { create: vi.fn(), getTop: vi.fn() };
	const notice = { dismiss: vi.fn(), present: vi.fn() };

	beforeEach(() => {
		vi.resetAllMocks();
		activeLanguage.set('en');
		operationalNotice.set(undefined);
		globalAlert.set(createDefaultPublicParameters().globalAlert);
		modals.create.mockResolvedValue(notice);
		TestBed.configureTestingModule({ providers: [
			{ provide: CustomerLanguageService, useValue: { initialize: vi.fn(), language: activeLanguage } },
			{
				provide: TranslateService,
				useValue: {
					getBrowserLang: vi.fn(), addLangs: vi.fn(), setFallbackLang: vi.fn(),
					use: vi.fn().mockReturnValue(of({})), instant: (): string => 'translated',
				},
			},
			{ provide: AppStateService, useValue: { globalAlert, operationalNotice } },
			{ provide: AnalyticsWrapper, useValue: { logEventWithParams: vi.fn() } },
			{ provide: ModalController, useValue: modals },
			{ provide: AlertController, useValue: alerts },
		] });
	});

	it('uses the saved language when supported, otherwise the browser language or English', async () => {
		const translate = TestBed.inject(TranslateService);
		const analytics = TestBed.inject(AnalyticsWrapper);
		const storage = vi.spyOn(Storage.prototype, 'getItem');
		const language = fc.oneof(fc.constantFrom('en', 'es'), fc.string());
		try {
			await fc.assert(
				fc.asyncProperty(
					fc.option(language),
					fc.option(language, { nil: undefined }),
					async (saved, browser) => {
						vi.clearAllMocks();
						storage.mockReturnValue(saved);
						vi.mocked(translate.getBrowserLang).mockReturnValue(
							browser,
						);
						await TestBed.inject(ApplicationService).initialize();
						const value = [saved, browser, 'en'].find(
							(lang) => lang === 'en' || lang === 'es',
						);
						expect(translate.use).toHaveBeenCalledWith(value);
						expect(
							analytics.logEventWithParams,
						).toHaveBeenCalledWith('default_language', { value });
					},
				),
				{
					seed: 20261213,
					numRuns: 16,
					examples: [
						['es', 'en'],
						['en', 'es'],
						[null, 'es'],
						['invalid', 'fr'],
						[null, undefined],
					],
				},
			);
		} finally {
			storage.mockRestore();
		}
	});

	it('uses the browser language even when the device blocks preference storage', async () => {
		const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked'); });
		try {
			const translate = TestBed.inject(TranslateService);
			vi.mocked(translate.getBrowserLang).mockReturnValue('es');
			await TestBed.inject(ApplicationService).initialize();
			expect(translate.use).toHaveBeenCalledWith('es');
		} finally {
			storage.mockRestore();
		}
	});

	it('replaces a localized alert and dismisses it when disabled', async () => {
		const first = { present: vi.fn(), dismiss: vi.fn() };
		const second = { present: vi.fn(), dismiss: vi.fn() };
		alerts.create.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
		await TestBed.inject(ApplicationService).initialize();
		globalAlert.update(value => ({ ...value, displayAlert: true, titleEn: 'One', messageEn: 'First', titleEs: 'Uno', messageEs: 'Primero' }));
		TestBed.tick();
		await vi.waitFor(() => expect(first.present).toHaveBeenCalledOnce());
		expect(alerts.create).toHaveBeenCalledWith(expect.objectContaining({ header: 'One', message: 'First' }));
		activeLanguage.set('es');
		TestBed.tick();
		await vi.waitFor(() => expect(first).toMatchObject({ header: 'Uno', message: 'Primero' }));
		expect(first.dismiss).not.toHaveBeenCalled();
		expect(first.present).toHaveBeenCalledOnce();
		globalAlert.update(value => ({ ...value, messageEs: 'Otro' }));
		TestBed.tick();
		await vi.waitFor(() => expect(second.present).toHaveBeenCalledOnce());
		expect(first.dismiss).toHaveBeenCalledOnce();
		globalAlert.update(value => ({ ...value, displayAlert: false }));
		TestBed.tick();
		await vi.waitFor(() => expect(second.dismiss).toHaveBeenCalledOnce());
		expect(alerts.create).toHaveBeenCalledTimes(2);
	});

	it.each(['maintenance', 'weather'] as const)('replaces an inherited notice once for %s even after minification', async mode => {
		const dismiss = vi.fn();
		const original = OperationalNoticeComponent.name;
		modals.getTop.mockResolvedValue({ component: OperationalNoticeComponent, dismiss });
		try {
			Object.defineProperty(OperationalNoticeComponent, 'name', { value: 'e', configurable: true });
			operationalNotice.set(mode);
			TestBed.inject(ApplicationService);
			TestBed.tick();
			await vi.waitFor(() => expect(notice.present).toHaveBeenCalledOnce());
			operationalNotice.set(mode);
			TestBed.tick();
			expect(dismiss).toHaveBeenCalledOnce();
			expect(modals.create).toHaveBeenCalledOnce();
			expect(modals.create).toHaveBeenCalledWith(expect.objectContaining({
				componentProps: { mode }, backdropDismiss: false, keepOnSignOut: true,
			}));
		} finally {
			Object.defineProperty(OperationalNoticeComponent, 'name', { value: original, configurable: true });
		}
	});

	it('serializes closure during an async open and leaves other dialogs alone', async () => {
		const other = { component: class Other {}, dismiss: vi.fn() };
		modals.getTop.mockResolvedValue(other);
		TestBed.inject(ApplicationService);
		TestBed.tick();
		expect(modals.create).not.toHaveBeenCalled();
		operationalNotice.set('weather');
		TestBed.tick();
		operationalNotice.set(undefined);
		TestBed.tick();
		await vi.waitFor(() => expect(notice.dismiss).toHaveBeenCalledOnce());
		expect(notice.present).toHaveBeenCalledBefore(notice.dismiss);
		expect(other.dismiss).not.toHaveBeenCalled();
		TestBed.resetTestingModule();
		operationalNotice.set('maintenance');
		expect(modals.create).toHaveBeenCalledOnce();
	});
});
