import type { ApplicationConfig } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { getAnalytics } from 'firebase/analytics';
import { initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { initializeAppCheck, type ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
	browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth,
} from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import {
	FIREBASE_ANALYTICS, FIREBASE_APP, FIREBASE_AUTH, FIREBASE_FUNCTIONS, PROGRAM_YEAR, SHOP_DAYS,
} from './tokens';
import { ANALYTICS_APP_AREA, optionalAnalytics } from './services/_analytics-wrapper';
import { provideRemoteConfigPublicParameters } from './services/remote-config-public-parameters.service';

export interface ShopConfig {
	production: boolean;
	appCheckEnabled: boolean;
	appCheckKey: string;
	programYear: number;
	shopDays: number[];
	emulatorPorts: { auth: number; functions: number; firestore: number; storage: number };
}

export const firebaseApi = {
	initializeApp, initializeAppCheck, initializeAuth, getFunctions, getAnalytics,
	connectAuthEmulator, connectFunctionsEmulator,
};

export const getServiceWorkerScriptUrl = (version: string): string =>
	`ngsw-worker.js?v=${encodeURIComponent(version)}`;

interface ShopRuntime {
	config: ShopConfig;
	firebaseConfig: FirebaseOptions;
	api: typeof firebaseApi;
	Captcha: typeof ReCaptchaEnterpriseProvider;
	area: 'customer' | 'admin';
	version: string;
	origin: string;
}

export function initializeShop({
	config, firebaseConfig, api, Captcha, area, version, origin,
}: ShopRuntime): { app: FirebaseApp; providers: ApplicationConfig['providers'] } {
	const { production, emulatorPorts } = config;
	const app = api.initializeApp(firebaseConfig);
	if (config.appCheckEnabled) {
		if (!production) {
			(self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
		}
		api.initializeAppCheck(app, { provider: new Captcha(config.appCheckKey), isTokenAutoRefreshEnabled: true });
	}

	// Both apps use password sign-in. Preserve browser session storage preferences without loading OAuth redirects.
	const auth = api.initializeAuth(app, {
		persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
	});
	if (!production) {
		api.connectAuthEmulator(auth, `http://127.0.0.1:${emulatorPorts.auth}`, { disableWarnings: true });
	}
	const functions = api.getFunctions(app, production ? origin : 'us-central1');
	if (!production) api.connectFunctionsEmulator(functions, '127.0.0.1', emulatorPorts.functions);

	const readLocal = async (name: string): Promise<unknown> => (await httpsCallable(functions, name)()).data;
	const providers: ApplicationConfig['providers'] = [
		provideServiceWorker(getServiceWorkerScriptUrl(version), {
			enabled: production,
			registrationStrategy: 'registerWhenStable:30000',
			updateViaCache: 'none',
		}),
		{ provide: FIREBASE_APP, useValue: app },
		{ provide: FIREBASE_AUTH, useValue: auth },
		{ provide: FIREBASE_FUNCTIONS, useValue: functions },
		{ provide: ANALYTICS_APP_AREA, useValue: area },
		{ provide: PROGRAM_YEAR, useValue: config.programYear },
		{ provide: SHOP_DAYS, useValue: config.shopDays },
		...provideRemoteConfigPublicParameters({
			useEmulator: !production,
			readLocal: () => readLocal('testReadPublicParameters'),
			readLocalWaitingList: () => readLocal('testReadWaitingListSettings'),
		}),
	];
	if (production) {
		providers.push({ provide: FIREBASE_ANALYTICS, useValue: optionalAnalytics(() => api.getAnalytics(app)) });
	}
	return { app, providers };
}
