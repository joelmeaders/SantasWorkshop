import { ApplicationService } from './app/core/services/application.service';
import { describe, expect, it, vi } from 'vitest';
import type { ApplicationConfig, ApplicationRef, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	FIREBASE_ANALYTICS,
	ANALYTICS_APP_AREA,
	FIREBASE_FIRESTORE,
	PUBLIC_PARAMETERS_SOURCE,
	PUBLIC_PARAMETERS_RUNTIME,
	RemoteConfigPublicParametersSource,
} from '@santashop/core/customer';
import { FIREBASE_FIRESTORE_LITE } from './app/core/tokens/customer-runtime.token';
import {
	bootstrapCustomerApplication,
	BootstrapApplication,
	CustomerAppConfig,
	getServiceWorkerScriptUrl,
	startCustomerApplication,
} from './bootstrap';
import { config } from './config';
import {
	firebase,
	localConfig,
	testBootstrap,
} from '../../test-helpers/bootstrap';
const application = {
	rootComponent: class TestAppComponent {} as Type<unknown>,
	routes: [],
};

describe('bootstrapCustomerApplication', () => {
	const appRef = {} as ApplicationRef;
	const bootstrap = vi.fn<BootstrapApplication>().mockResolvedValue(appRef);
	const dependencies = {
		...firebase,
		ReCaptchaEnterpriseProvider: vi.fn(),
		getStorage: vi.fn().mockReturnValue('storage'),
		getFirestoreLite: vi.fn().mockReturnValue('firestore'),
		connectStorageEmulator: vi.fn(),
		connectFirestoreLiteEmulator: vi.fn(),
	};
	async function start(settings: CustomerAppConfig): Promise<ApplicationConfig['providers']> {
		bootstrap.mockClear();
		const ref = await bootstrapCustomerApplication(
			settings,
			{ projectId: 'demo-santashop' },
			dependencies,
			application,
			bootstrap,
			firebase.enableProdMode,
		);
		expect(ref).toBe(appRef);
		expect(bootstrap).toHaveBeenCalledOnce();
		return bootstrap.mock.calls[0][1].providers;
	}
	testBootstrap(
		config.version,
		getServiceWorkerScriptUrl,
		start,
		location.origin,
	);

	it('keeps customer context when production analytics is unavailable', async () => {
		firebase.getAnalytics.mockImplementationOnce(() => {
			throw new Error('Analytics unavailable');
		});
		const providers = await start({ ...localConfig, production: true });
		expect(providers).toContainEqual({
			provide: FIREBASE_ANALYTICS,
			useValue: null,
		});
		expect(providers).toContainEqual({
			provide: ANALYTICS_APP_AREA,
			useValue: 'customer',
		});
	});

	it('connects local storage and Firestore Lite and uses Remote Config as the public parameter source', async () => {
		const providers = await start(localConfig);
		expect(dependencies.connectStorageEmulator).toHaveBeenCalledWith(
			'storage',
			'127.0.0.1',
			9199,
		);
		expect(dependencies.connectFirestoreLiteEmulator).toHaveBeenCalledWith(
			'firestore',
			'127.0.0.1',
			8080,
		);
		const initialize = vi.fn().mockResolvedValue(undefined);
		const startApplication = vi.fn();
		TestBed.configureTestingModule({ providers: [
			...providers,
			{ provide: ApplicationService, useValue: { initialize: startApplication } },
			{ provide: PUBLIC_PARAMETERS_RUNTIME, useValue: { local: true, initialize, listen: vi.fn() } },
		] });
		expect(TestBed.inject(FIREBASE_FIRESTORE_LITE)).toBe('firestore');
		expect(TestBed.inject(FIREBASE_FIRESTORE, null)).toBeNull();
		const source = TestBed.inject(PUBLIC_PARAMETERS_SOURCE);
		expect(source).toBeInstanceOf(RemoteConfigPublicParametersSource);
		expect(source).toBe(TestBed.inject(RemoteConfigPublicParametersSource));
		expect(initialize).toHaveBeenCalledOnce();
		expect(startApplication).toHaveBeenCalledOnce();
	});
	it('reports bootstrap rejection without leaving an unhandled promise', async (): Promise<void> => {
		const error = new Error('bootstrap failed');
		const logError = vi.fn();

		startCustomerApplication(
			vi.fn<() => Promise<ApplicationRef>>().mockRejectedValue(error),
			logError,
		);

		await vi.waitFor(() => expect(logError).toHaveBeenCalledWith(error));
	});
});
