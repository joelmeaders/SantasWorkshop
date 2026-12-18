import { TestBed } from '@angular/core/testing';
import { FIREBASE_APP, FIREBASE_FIRESTORE, FIREBASE_STORAGE } from '@santashop/core';
import { COLLECTION_SCHEMA } from '@santashop/models';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { expect, it, vi } from 'vitest';
import { localConfig } from '../../../../../test-helpers/bootstrap';
import { CustomerDatabase } from '../../core/services/customer-database';
import { CUSTOMER_APP_CONFIG } from '../../core/tokens/customer-runtime.token';
import { FULL_FIRESTORE_ROUTE_PROVIDERS } from './full-firestore.providers';

it.each([false, true])('shares one Firestore client, defers storage and isolates emulator connections (production=%s)', async (production) => {
	const storage = {} as FirebaseStorage;
	const firestore = {} as Firestore;
	vi.clearAllMocks();
	vi.mocked(getStorage).mockReturnValue(storage);
	vi.mocked(getFirestore).mockReturnValue(firestore);
	vi.mocked(getDocFromServer, { partial: true }).mockResolvedValue({ data: (): object => ({ preferredLanguage: 'es' }) });
	const emulatorPorts = { ...localConfig.emulatorPorts, firestore: 8180 };
	TestBed.configureTestingModule({ providers: [
		...FULL_FIRESTORE_ROUTE_PROVIDERS,
		{ provide: FIREBASE_APP, useValue: { name: 'shop' } },
		{ provide: CUSTOMER_APP_CONFIG, useValue: { ...localConfig, production, emulatorPorts } },
	] });
	expect(getFirestore).not.toHaveBeenCalled();
	await expect(TestBed.inject(CustomerDatabase).preferredLanguage('customer')).resolves.toBe('es');
	expect(doc).toHaveBeenCalledWith(firestore, COLLECTION_SCHEMA.users, 'customer');
	expect(TestBed.inject(FIREBASE_FIRESTORE)).toBe(firestore);
	expect(getFirestore).toHaveBeenCalledOnce();
	expect(getStorage).not.toHaveBeenCalled();
	expect(TestBed.inject(FIREBASE_STORAGE)).toBe(storage);
	if (production) {
		expect(connectFirestoreEmulator).not.toHaveBeenCalled();
		expect(connectStorageEmulator).not.toHaveBeenCalled();
	} else {
		expect(connectFirestoreEmulator).toHaveBeenCalledExactlyOnceWith(firestore, '127.0.0.1', 8180);
		expect(connectStorageEmulator).toHaveBeenCalledExactlyOnceWith(storage, '127.0.0.1', 9199);
	}
});
