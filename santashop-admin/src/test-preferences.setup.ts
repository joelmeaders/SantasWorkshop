import { beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateLoader } from '@ngx-translate/core';
import { AdminTranslationLoader } from './app/shared/preferences/admin-language.providers';

beforeEach(() => {
	localStorage.removeItem('santashop-admin-language');
	localStorage.removeItem('santashop-admin-theme');
	TestBed.configureTestingModule({
		providers: [
			provideTranslateService({
				fallbackLang: 'en',
				loader: { provide: TranslateLoader, useClass: AdminTranslationLoader },
			}),
		],
	});
});
