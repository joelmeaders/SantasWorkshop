import { TestBed } from '@angular/core/testing';
import { FIREBASE_APP, FIREBASE_FIRESTORE } from '@santashop/core/admin/firestore';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore/lite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config';
import { ADMIN_FIRESTORE_ROUTE_PROVIDERS } from './admin-firestore.providers';

describe('admin Firestore Lite', () => {
	const production = config.production;
	afterEach(() => {
		config.production = production;
		vi.clearAllMocks();
	});

	it.each([true, false])('connects only local staff sessions to the configured emulator (production=%s)', (prod) => {
		config.production = prod;
		const db = {} as Firestore;
		vi.mocked(getFirestore).mockReturnValue(db);
		for (let visit = 0; visit < 2; visit++) {
			TestBed.configureTestingModule({
				providers: [...ADMIN_FIRESTORE_ROUTE_PROVIDERS, { provide: FIREBASE_APP, useValue: {} }],
			});
			expect(TestBed.inject(FIREBASE_FIRESTORE)).toBe(db);
			TestBed.resetTestingModule();
		}
		if (prod) expect(connectFirestoreEmulator).not.toHaveBeenCalled();
		else expect(connectFirestoreEmulator).toHaveBeenCalledExactlyOnceWith(db, '127.0.0.1', config.emulatorPorts.firestore);
	});
});
