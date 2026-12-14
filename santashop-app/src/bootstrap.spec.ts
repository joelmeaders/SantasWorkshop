import { describe, expect, it, vi } from 'vitest';
import type { ApplicationRef, Type } from '@angular/core';
import {
	FIREBASE_ANALYTICS,
	ANALYTICS_APP_AREA,
	FIREBASE_FIRESTORE,
	PUBLIC_PARAMETERS_SOURCE,
} from '@santashop/core';
import { RemoteConfigPublicParametersSource } from '@santashop/core/customer';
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
	async function start(settings: CustomerAppConfig): Promise<unknown[]> {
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
		expect(providers).toContain(RemoteConfigPublicParametersSource);
		expect(providers).toContainEqual({
			provide: FIREBASE_FIRESTORE_LITE,
			useValue: 'firestore',
		});
		expect(providers).toContainEqual({
			provide: PUBLIC_PARAMETERS_SOURCE,
			useExisting: RemoteConfigPublicParametersSource,
		});
		expect(providers).not.toContainEqual(
			expect.objectContaining({ provide: FIREBASE_FIRESTORE }),
		);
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
