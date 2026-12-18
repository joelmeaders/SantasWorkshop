import {
	addDoc, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore,
	query as createQuery, setDoc, type Firestore,
	type CollectionReference, type DocumentData, type DocumentReference,
	type Query, type QueryConstraint, type SetOptions,
} from 'firebase/firestore/lite';
import { defer, map, type Observable } from 'rxjs';
import { Injectable, inject } from '@angular/core';
import type { FirebaseApp } from 'firebase/app';
import type { ShopConfig } from '../app-runtime';
import { FIREBASE_FIRESTORE } from '../tokens';

const connected = new WeakSet<Firestore>();

/** Both the language preference and the protected routes can be first to request this client. */
export function getShopFirestore(app: FirebaseApp, config: ShopConfig): Firestore {
	const db = getFirestore(app);
	if (!config.production && !connected.has(db)) {
		connectFirestoreEmulator(db, '127.0.0.1', config.emulatorPorts.firestore);
		connected.add(db);
	}
	return db;
}

export { timestampToDate as timestampDateFix } from '../helpers/date-time';

export type idField<T> = keyof T & keyof NonNullable<T>;

function withId<T>(data: T, id: string, field?: PropertyKey): T {
	return field && data ? { ...data, [field]: id } : data;
}

@Injectable({ providedIn: 'root' })
export class FirestoreWrapper {
	private readonly firestore = inject(FIREBASE_FIRESTORE);

	public readonly collection = <T = DocumentData>(path: string): CollectionReference<T> =>
		collection(this.firestore, path) as CollectionReference<T>;

	public readonly collectionQuery = <T = DocumentData, U extends string = never>(
		query: Query<T>, idField?: (U | keyof T) & keyof NonNullable<T>,
	): Observable<((T & Record<U, string>) | NonNullable<T>)[]> =>
		defer(() => getDocs(query)).pipe(
			map(({ docs }) => docs.map((item) => withId(item.data(), item.id, idField) as T & Record<U, string>)),
		);

	public readonly doc = <T = DocumentData>(
		reference: CollectionReference<T>, path?: string,
	): DocumentReference<T> => path ? doc(reference, path) : doc(reference);

	public readonly docData = <T = DocumentData>(
		ref: DocumentReference<T>, options?: { idField?: keyof T },
	): Observable<T | undefined> =>
		defer(() => getDoc(ref)).pipe(
			map((snapshot) => snapshot.exists() ? withId(snapshot.data(), snapshot.id, options?.idField) : undefined),
		);

	public readonly query = <T = DocumentData>(
		reference: CollectionReference<T>, constraints: QueryConstraint[] = [],
	): Query<T> => createQuery(reference, ...constraints);

	public readonly addDoc = <T>(ref: CollectionReference<T>, value: T): Promise<DocumentReference<T>> =>
		addDoc(ref, value);

	public readonly setDoc = <T = DocumentData>(
		ref: DocumentReference<T>, value: T, options?: SetOptions,
	): Promise<void> => options ? setDoc(ref, value, options) : setDoc(ref, value);

	public readonly deleteDoc = <T = DocumentData>(ref: DocumentReference<T>): Promise<void> => deleteDoc(ref);
}
