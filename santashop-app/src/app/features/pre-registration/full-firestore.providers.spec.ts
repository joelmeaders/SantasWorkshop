import { TestBed } from '@angular/core/testing';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { FULL_FIRESTORE_ROUTE_PROVIDERS } from './full-firestore.providers';
import type { FirebaseApp } from 'firebase/app';
import type { Firestore } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import { CUSTOMER_APP_CONFIG, type CustomerAppConfig } from '../../core/tokens/customer-runtime.token';
import {
	FIREBASE_APP, FIREBASE_STORAGE, initializeFullFirestore,
	type FullFirestoreDependencies,
} from '@santashop/core';


const config = (production: boolean): CustomerAppConfig => ({
	appCheckEnabled: false,
	appCheckKey: '',
	emulatorPorts: {
		auth: 9099,
		firestore: 8180,
		functions: 5001,
		storage: 9199,
	},
	production,
	programYear: 2026,
	shopDays: [12, 13, 15, 16],
});

describe('initializeFullFirestore', () => {
	it('connects the lazy full client to the configured local emulator', () => {
		const firestore = {} as Firestore;
		const dependencies: FullFirestoreDependencies = {
			connectFirestoreEmulator: vi.fn(),
			getFirestore: vi.fn().mockReturnValue(firestore),
		};
		const app = {} as FirebaseApp;

		expect(initializeFullFirestore(app, config(false), dependencies)).toBe(
			firestore,
		);
		expect(dependencies.getFirestore).toHaveBeenCalledWith(app);
		expect(dependencies.connectFirestoreEmulator).toHaveBeenCalledWith(
			firestore,
			'127.0.0.1',
			8180,
		);
	});

	it('does not connect the production client to an emulator', () => {
		const dependencies: FullFirestoreDependencies = {
			connectFirestoreEmulator: vi.fn(),
			getFirestore: vi.fn().mockReturnValue({}),
		};

		initializeFullFirestore({} as FirebaseApp, config(true), dependencies);

		expect(dependencies.connectFirestoreEmulator).not.toHaveBeenCalled();
	});
});

it.each([false, true])('defers ticket storage and uses the local port only outside production (production=%s)', (production) => {
	const storage = {} as FirebaseStorage;
	vi.mocked(getStorage).mockReset().mockReturnValue(storage);
	vi.mocked(connectStorageEmulator).mockClear();
	TestBed.configureTestingModule({ providers: [
		...FULL_FIRESTORE_ROUTE_PROVIDERS,
		{ provide: FIREBASE_APP, useValue: { name: 'shop' } },
		{ provide: CUSTOMER_APP_CONFIG, useValue: config(production) },
	] });
	expect(getStorage).not.toHaveBeenCalled();
	expect(TestBed.inject(FIREBASE_STORAGE)).toBe(storage);
	if (production) expect(connectStorageEmulator).not.toHaveBeenCalled();
	else expect(connectStorageEmulator).toHaveBeenCalledExactlyOnceWith(storage, '127.0.0.1', 9199);
});
