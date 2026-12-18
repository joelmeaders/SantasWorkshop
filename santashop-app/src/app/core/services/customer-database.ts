import { Injectable, inject } from '@angular/core';
import { FIREBASE_APP, initializeFullFirestore } from '@santashop/core';
import { COLLECTION_SCHEMA, type User } from '@santashop/models';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { CUSTOMER_APP_CONFIG } from '../tokens/customer-runtime.token';

// Loaded on sign-in. Profile reads and registration listeners must share a single, emulator-aware client.
@Injectable({ providedIn: 'root' })
export class CustomerDatabase {
	public readonly client = initializeFullFirestore(inject(FIREBASE_APP), inject(CUSTOMER_APP_CONFIG), {
		connectFirestoreEmulator, getFirestore,
	});

	public async preferredLanguage(uid: string): Promise<User['preferredLanguage']> {
		const snapshot = await getDocFromServer(doc(this.client, COLLECTION_SCHEMA.users, uid));
		return (snapshot.data() as User | undefined)?.preferredLanguage;
	}
}
