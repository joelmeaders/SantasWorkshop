import { Injectable, inject } from '@angular/core';
import { from, map, type Observable } from 'rxjs';
import type {
	CollectionReference, DocumentData, DocumentReference, FirestoreDataConverter, FirestoreError,
	QueryConstraint, QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import { FirestoreWrapper } from './_firestore-wrapper';

// Lite reports a failed fetch without an HTTP status as "unknown".
export function isTransientReadError(error: FirestoreError): boolean {
	return ['unknown', 'unavailable', 'deadline-exceeded'].includes(error?.code);
}

function converter<T>(): FirestoreDataConverter<T> {
	return {
		toFirestore: (value: T): DocumentData => value as DocumentData,
		fromFirestore: (snapshot: QueryDocumentSnapshot): T => ({ ...snapshot.data() }) as T,
	};
}

@Injectable({ providedIn: 'root' })
export class FireRepoLite {
	private readonly db = inject(FirestoreWrapper);

	public randomId(): string {
		return this.db.doc(this.db.collection('_')).id;
	}

	public collection<T = DocumentData>(collectionPath: string): IFireRepoCollection<T> {
		const collection = (): CollectionReference<T> => this.db.collection<T>(collectionPath);
		const ref = (id: string): DocumentReference<T> => this.db.doc(collection(), id);
		const write = (id: string, value: T, merge?: boolean): Observable<DocumentReference<T>> => {
			const document = ref(id);
			const options = merge === undefined ? undefined : { merge };
			return from(this.db.setDoc(document, value, options)).pipe(map(() => document));
		};

		return {
			collectionPathName: collectionPath,
			read: (id, idField) => this.db.docData(ref(id), { idField }),
			readMany: (constraints, idField) =>
				this.db.collectionQuery(this.db.query(collection(), constraints), idField),
			add: (value) => from(this.db.addDoc(collection(), value).then((item) => item.withConverter(converter<T>()))),
			addById: (id, value) => write(id, value),
			update: (id, value, merge = false) => write(id, value, merge),
			delete: (id) => from(this.db.deleteDoc(ref(id))),
		};
	}
}

export interface IFireRepoCollection<T = DocumentData> {
	collectionPathName: string;

	/** Each subscription reads once from the server and completes. idField receives the document ID. */
	read(documentId: string, idField?: Extract<keyof T, string>): Observable<T | undefined>;
	readMany(queryConstraints?: QueryConstraint[], idField?: Extract<keyof T, string>): Observable<T[]>;

	add(document: T): Observable<DocumentReference<T>>;
	addById(documentId: string, document: T): Observable<DocumentReference<T>>;
	/** setDoc creates missing records. Existing data is replaced unless merge is true. */
	update(documentId: string, document: T, merge: boolean): Observable<DocumentReference<T>>;
	delete(documentId: string): Observable<void>;
}
