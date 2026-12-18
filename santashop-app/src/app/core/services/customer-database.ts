import { Injectable, inject } from '@angular/core';
import { FIREBASE_APP, getShopFirestore } from '@santashop/core';
import { COLLECTION_SCHEMA, type User } from '@santashop/models';
import { doc, getDoc } from 'firebase/firestore/lite';
import { CUSTOMER_APP_CONFIG } from '../tokens/customer-runtime.token';

// Loaded on sign-in. Profile reads and registration reads must share a single, emulator-aware client.
@Injectable({ providedIn: 'root' })
export class CustomerDatabase {
	public readonly client = getShopFirestore(inject(FIREBASE_APP), inject(CUSTOMER_APP_CONFIG));

	public async preferredLanguage(uid: string): Promise<User['preferredLanguage']> {
		const snapshot = await getDoc(doc(this.client, COLLECTION_SCHEMA.users, uid));
		return (snapshot.data() as User | undefined)?.preferredLanguage;
	}
}
