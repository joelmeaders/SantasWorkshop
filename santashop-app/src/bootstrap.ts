import { ApplicationService } from './app/core/services/application.service';
import { provideCustomerUI } from '@santashop/core/ui';
import { provideAppInitializer, inject, type ApplicationConfig, type ApplicationRef, enableProdMode, type Type } from '@angular/core';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideRouter, type Routes } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';
import { MOBILE_EVENT, initializeShop, type firebaseApi } from '@santashop/core/customer';
import type { FirebaseOptions } from 'firebase/app';
import type { ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
	CUSTOMER_APP_CONFIG, type CustomerAppConfig,
} from './app/core/tokens/customer-runtime.token';
import { config } from './config';

export type { CustomerAppConfig } from './app/core/tokens/customer-runtime.token';
export { getServiceWorkerScriptUrl } from '@santashop/core/customer';

export type FirebaseBootstrapDependencies = typeof firebaseApi & {
	ReCaptchaEnterpriseProvider: typeof ReCaptchaEnterpriseProvider;
};

export type BootstrapApplication = (
	rootComponent: Type<unknown>, options: ApplicationConfig,
) => Promise<ApplicationRef>;

export interface CustomerApplication {
	rootComponent: Type<unknown>;
	routes: Routes;
}

export function bootstrapCustomerApplication(
	appConfig: CustomerAppConfig,
	firebaseConfig: FirebaseOptions,
	firebase: FirebaseBootstrapDependencies,
	application: CustomerApplication,
	bootstrap: BootstrapApplication,
	activateProdMode: () => void = enableProdMode,
): Promise<ApplicationRef> {
	const { providers } = initializeShop({
		config: appConfig,
		firebaseConfig,
		api: firebase,
		Captcha: firebase.ReCaptchaEnterpriseProvider,
		area: 'customer',
		version: config.version,
		origin: location.origin,
	});
	if (appConfig.production) activateProdMode();

	return bootstrap(application.rootComponent, {
		providers: [
			...providers,
			provideRouter(application.routes),
			provideHttpClient(withXhr(), withInterceptorsFromDi()),
			provideCustomerUI(),
			provideAppInitializer(() => { void inject(ApplicationService).initialize(); }),
			provideTranslateService({
				fallbackLang: 'en',
				loader: provideTranslateHttpLoader({ prefix: './assets/i18n/', suffix: '.json' }),
			}),
			{ provide: CUSTOMER_APP_CONFIG, useValue: appConfig },
			{ provide: MOBILE_EVENT, useValue: true },
		],
	});
}

export function startCustomerApplication(
	bootstrap: () => Promise<ApplicationRef>, logError: (error: unknown) => void = console.log,
): void {
	void bootstrap().catch(logError);
}
