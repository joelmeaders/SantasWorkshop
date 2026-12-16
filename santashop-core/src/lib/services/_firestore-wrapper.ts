import {
	addDoc, collection, deleteDoc, doc, onSnapshot, query as createQuery, setDoc,
	type CollectionReference, type Firestore, type FirestoreSettings, type DocumentData, type DocumentReference, type DocumentSnapshot,
	type Query, type QueryConstraint, type QuerySnapshot, type SetOptions, type Timestamp,
} from 'firebase/firestore';
import { map, type Observable } from 'rxjs';
import { Injectable, NgZone, inject } from '@angular/core';
import { FIREBASE_FIRESTORE } from '../tokens';
import { firebaseEvents } from './firebase-events';
import type { FirebaseApp } from 'firebase/app';
import type { ShopConfig } from '../app-runtime';

export interface FullFirestoreDependencies {
	connectFirestoreEmulator(firestore: Firestore, host: string, port: number): void;
	getFirestore(app: FirebaseApp): Firestore;
	/** Only the staff emulator uses a dedicated long-polling client. */
	initializeFirestore?(app: FirebaseApp, settings: FirestoreSettings): Firestore;
}

export function initializeFullFirestore(
	app: FirebaseApp, config: ShopConfig, sdk: FullFirestoreDependencies,
): Firestore {
	if (config.production) return sdk.getFirestore(app);
	const firestore = sdk.initializeFirestore
		? sdk.initializeFirestore(app, { experimentalForceLongPolling: true })
		: sdk.getFirestore(app);
	sdk.connectFirestoreEmulator(firestore, '127.0.0.1', config.emulatorPorts.firestore);
	return firestore;
}

// A model Date may be a Firestore timestamp at the wire boundary.
export const timestampDateFix = (date: Date): Date =>
	(date as unknown as Timestamp)?.toDate?.() ?? date;

export type idField<T> = keyof T & keyof NonNullable<T>;

function withId<T>(data: T, id: string, field?: PropertyKey): T {
	return field && data ? { ...data, [field]: id } : data;
}

@Injectable({ providedIn: 'root' })
export class FirestoreWrapper {
	private readonly firestore = inject(FIREBASE_FIRESTORE);
	private readonly zone = inject(NgZone);

	public readonly collection = <T = DocumentData>(path: string): CollectionReference<T> =>
		collection(this.firestore, path) as CollectionReference<T>;

	public readonly collectionQuery = <T = DocumentData, U extends string = never>(
		query: Query<T>, idField?: (U | keyof T) & keyof NonNullable<T>,
	): Observable<((T & Record<U, string>) | NonNullable<T>)[]> =>
		firebaseEvents<QuerySnapshot<T>>(this.zone, (next, error) => onSnapshot(query, next, error)).pipe(
			map(({ docs }) => docs.map((item) => withId(item.data(), item.id, idField) as T & Record<U, string>)),
		);

	public readonly doc = <T = DocumentData>(
		reference: CollectionReference<T>, path?: string,
	): DocumentReference<T> => path ? doc(reference, path) : doc(reference);

	public readonly docData = <T = DocumentData>(
		ref: DocumentReference<T>, options?: { idField?: keyof T },
	): Observable<T | undefined> =>
		firebaseEvents<DocumentSnapshot<T>>(this.zone, (next, error) => onSnapshot(ref, next, error)).pipe(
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
