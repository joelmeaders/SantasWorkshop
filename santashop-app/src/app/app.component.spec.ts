import * as fc from 'fast-check';
import { CustomerLanguageService } from './core/services/customer-language.service';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { createTranslateServiceMock } from '../test-helpers';

import { AlertController, Platform } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';

import { AppComponent } from './app.component';
import { AnalyticsWrapper, AppStateService } from '@santashop/core/customer';
import { of } from 'rxjs';
import { ApplicationService } from './core/services/application.service';

describe('AppComponent', () => {
	let platformSpy: Mocked<Pick<Platform, 'ready'>>;
	beforeEach(() => {
		platformSpy = { ready: vi.fn().mockResolvedValue('dom') };

		const appStateSpy = {
			globalAlert$: of({ enabled: false }),
		};

		TestBed.configureTestingModule({
			providers: [
				AppComponent,
				{
					provide: CustomerLanguageService,
					useValue: { initialize: vi.fn() },
				},
				{ provide: Platform, useValue: platformSpy },
				{
					provide: TranslateService,
					useFactory: createTranslateServiceMock,
				},
				{ provide: AppStateService, useValue: appStateSpy },
				{
					provide: AnalyticsWrapper,
					useValue: { logEventWithParams: vi.fn() },
				},
				{
					provide: ApplicationService,
					useValue: {},
				},
				{
					provide: AlertController,
					useValue: {
						create: vi.fn().mockName('AlertController.create'),
					},
				},
			],
		});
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
						const app = TestBed.runInInjectionContext(
							() => new AppComponent(),
						);
						await app.initializeApp();
						const value = [saved, browser, 'en'].find(
							(lang) => lang === 'en' || lang === 'es',
						);
						expect(platformSpy.ready).toHaveBeenCalledOnce();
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
			await TestBed.inject(AppComponent).initializeApp();
			expect(translate.use).toHaveBeenCalledWith('es');
		} finally {
			storage.mockRestore();
		}
	});

	it('replaces an open global alert and dismisses it when disabled', async () => {
		const firstAlert = { present: vi.fn(), dismiss: vi.fn() };
		const secondAlert = { present: vi.fn(), dismiss: vi.fn() };
		const create = TestBed.inject(AlertController).create as ReturnType<
			typeof vi.fn
		>;
		create
			.mockResolvedValueOnce(firstAlert)
			.mockResolvedValueOnce(secondAlert);
		const component = TestBed.inject(AppComponent);
		await component.showGlobalMessage({ title: 'First', message: 'One' });
		await component.showGlobalMessage({ title: 'Second', message: 'Two' });
		expect(firstAlert.dismiss).toHaveBeenCalledTimes(1);
		expect(secondAlert.present).toHaveBeenCalledTimes(1);
		await component.showGlobalMessage();
		expect(secondAlert.dismiss).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledTimes(2);
	});
});
