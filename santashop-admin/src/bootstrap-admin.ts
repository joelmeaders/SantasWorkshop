import { provideAdminUI } from '@santashop/core/ui';
import { enableProdMode } from '@angular/core';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, TitleStrategy } from '@angular/router';
import { ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { firebaseApi, initializeShop, type ShopConfig } from '@santashop/core/admin';
import { AppComponent } from './app/app.component';
import { AdminTitleStrategy } from './app/shared/preferences/admin-title.strategy';
import { provideAdminLanguage } from './app/shared/preferences/admin-language.providers';
import { provideRegistrationReview } from './app/pages/admin/stats/registration-review/registration-review-callables';
import { routes } from './app/app.routes';
import { config } from './config';
import { firebaseConfig } from './firebase.config';

export { getServiceWorkerScriptUrl } from '@santashop/core/admin';
export type AdminBootstrapConfig = ShopConfig;

const defaultDependencies = {
	...firebaseApi, bootstrapApplication, enableProdMode,
	provideHttpClient, provideAdminUI, provideRouter, withInterceptorsFromDi, withXhr,
	reCaptchaEnterpriseProvider: ReCaptchaEnterpriseProvider,
};
export type AdminBootstrapDependencies = Readonly<typeof defaultDependencies>;

export interface AdminBootstrapOptions {
	readonly appComponent: typeof AppComponent;
	readonly config: AdminBootstrapConfig;
	readonly dependencies: AdminBootstrapDependencies;
	readonly firebaseConfig: typeof firebaseConfig;
	readonly logger: (error: unknown) => void;
	readonly origin: string;
	readonly routes: typeof routes;
}

const defaultOptions: AdminBootstrapOptions = {
	appComponent: AppComponent,
	config, dependencies: defaultDependencies, firebaseConfig,
	logger: (error: unknown): void => console.log(error),
	origin: location.origin,
	routes,
};

export function bootstrapAdminApplication(overrides: Partial<AdminBootstrapOptions> = {}): Promise<void> {
	const options = { ...defaultOptions, ...overrides };
	const { config: settings, dependencies } = options;
	const { providers } = initializeShop({
		config: settings,
		firebaseConfig: options.firebaseConfig,
		api: dependencies,
		Captcha: dependencies.reCaptchaEnterpriseProvider,
		area: 'admin',
		version: config.version,
		origin: options.origin,
	});
	if (settings.production) dependencies.enableProdMode();

	return dependencies.bootstrapApplication(options.appComponent, {
		providers: [
			{ provide: TitleStrategy, useClass: AdminTitleStrategy },
			...providers,
			dependencies.provideRouter(options.routes),
			dependencies.provideHttpClient(dependencies.withXhr(), dependencies.withInterceptorsFromDi()),
			dependencies.provideAdminUI(),
			provideAdminLanguage(),
			provideRegistrationReview(),
		],
	}).then(() => undefined).catch(options.logger);
}
