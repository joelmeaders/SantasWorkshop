import { TestBed } from '@angular/core/testing';
import { httpsCallable } from 'firebase/functions';
import { describe, expect, it, vi } from 'vitest';
import {
	FIREBASE_ANALYTICS,
	ANALYTICS_APP_AREA,
	FIREBASE_FIRESTORE,
	PUBLIC_PARAMETERS_RUNTIME,
	PROGRAM_YEAR,
	SHOP_DAYS,
} from '@santashop/core/admin';
import {
	bootstrapAdminApplication,
	type AdminBootstrapConfig,
	type AdminBootstrapDependencies,
	type AdminBootstrapOptions,
	getServiceWorkerScriptUrl,
} from './bootstrap-admin';
import { config } from './config';
import {
	firebase,
	localConfig,
	testBootstrap,
} from '../../test-helpers/bootstrap';
describe('admin bootstrap', () => {
	const logger = vi.fn();
	const origin = 'https://admin.example.test';
	const dependencies = {
		...firebase,
		bootstrapApplication: vi.fn().mockResolvedValue(undefined),
		provideHttpClient: vi.fn(),
		provideIonicAngular: vi.fn(),
		provideRouter: vi.fn(),
		reCaptchaEnterpriseProvider: vi.fn(),
		withInterceptorsFromDi: vi.fn(),
		withXhr: vi.fn(),
	};
	async function start(settings: AdminBootstrapConfig): Promise<unknown[]> {
		logger.mockClear();
		dependencies.bootstrapApplication.mockClear();
		await bootstrapAdminApplication({
			config: settings,
			dependencies: dependencies as unknown as AdminBootstrapDependencies,
			firebaseConfig: createFirebaseConfig(),
			logger,
			origin,
		});
		expect(dependencies.bootstrapApplication).toHaveBeenCalledOnce();
		return dependencies.bootstrapApplication.mock.calls[0][1].providers;
	}
	testBootstrap(config.version, getServiceWorkerScriptUrl, start, origin);

	it('provides season settings and local public parameters without loading Firestore', async () => {
		const providers = await start(localConfig);
		expect(firebase.initializeApp).toHaveBeenCalledWith(
			expect.objectContaining({ projectId: 'test-project' }),
		);
		expect(providers).toContainEqual({
			provide: PROGRAM_YEAR,
			useValue: 2026,
		});
		expect(providers).toContainEqual({
			provide: SHOP_DAYS,
			useValue: [12, 13, 15, 16],
		});
		const callable = vi
			.fn()
			.mockResolvedValue({ data: { local: 'fixture' } });
		vi.mocked(httpsCallable).mockReturnValue(
			callable as unknown as ReturnType<typeof httpsCallable>,
		);
		TestBed.configureTestingModule({
			providers: providers.filter(
				(provider) =>
					typeof provider === 'object' &&
					provider !== null &&
					'provide' in provider,
			) as never[],
		});
		const runtime = TestBed.inject(PUBLIC_PARAMETERS_RUNTIME);
		expect(runtime.local).toBe(true);
		await expect(runtime.refresh()).resolves.toEqual({ local: 'fixture' });
		expect(httpsCallable).toHaveBeenCalledWith(
			'functions',
			'testReadPublicParameters',
		);
		expect(providers).not.toContainEqual(
			expect.objectContaining({ provide: FIREBASE_FIRESTORE }),
		);
	});
	it.each([true, false])(
		'provides admin context when production analytics availability is %s',
		async (available) => {
			if (!available)
				firebase.getAnalytics.mockImplementationOnce(() => {
					throw new Error('Analytics unavailable');
				});
			const providers = await start({ ...localConfig, production: true });
			expect(providers).toContainEqual({
				provide: FIREBASE_ANALYTICS,
				useValue: available ? 'analytics' : null,
			});
			expect(providers).toContainEqual({
				provide: ANALYTICS_APP_AREA,
				useValue: 'admin',
			});
			expect(logger).not.toHaveBeenCalled();
		},
	);
	it('reports a rejected bootstrap to the logger', async () => {
		const error = new Error('bootstrap failed');
		dependencies.bootstrapApplication.mockRejectedValueOnce(error);
		await start(localConfig);
		expect(logger).toHaveBeenCalledWith(error);
	});
});

function createFirebaseConfig(): AdminBootstrapOptions['firebaseConfig'] {
	return {
		apiKey: 'test-api-key',
		authDomain: 'test-project.firebaseapp.com',
		databaseURL: 'http://127.0.0.1:9000?ns=test-project',
		projectId: 'test-project',
		storageBucket: 'test-project.appspot.com',
		messagingSenderId: '000000000000',
		appId: '1:000000000000:web:test',
		measurementId: 'G-TEST',
	};
}
