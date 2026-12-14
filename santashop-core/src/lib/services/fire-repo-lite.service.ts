import { Injectable, inject } from '@angular/core';
import { from, map, type Observable } from 'rxjs';
import type {
	CollectionReference, DocumentData, DocumentReference, FirestoreDataConverter,
	QueryConstraint, QueryDocumentSnapshot, SnapshotOptions,
} from 'firebase/firestore';
import { FirestoreWrapper } from './_firestore-wrapper';

function converter<T>(): FirestoreDataConverter<T> {
	return {
		toFirestore: (value: T): DocumentData => value as DocumentData,
		fromFirestore: (snapshot: QueryDocumentSnapshot, options: SnapshotOptions): T => ({ ...snapshot.data(options) }) as T,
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

	/** Read a live document or query. The optional idField is populated from each snapshot's ID. */
	read(documentId: string, idField?: Extract<keyof T, string>): Observable<T | undefined>;
	readMany(queryConstraints?: QueryConstraint[], idField?: Extract<keyof T, string>): Observable<T[]>;

	add(document: T): Observable<DocumentReference<T>>;
	addById(documentId: string, document: T): Observable<DocumentReference<T>>;
	/** setDoc creates missing records. Existing data is replaced unless merge is true. */
	update(documentId: string, document: T, merge: boolean): Observable<DocumentReference<T>>;
	delete(documentId: string): Observable<void>;
}
