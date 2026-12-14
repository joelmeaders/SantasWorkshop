import { inject, Injectable, InjectionToken } from '@angular/core';
import {
	collection,
	doc,
	getDoc,
	getDocs,
	query,
	type Firestore,
	type QueryConstraint,
} from 'firebase/firestore/lite';
import { defer, map, type Observable } from 'rxjs';

export const ADMIN_FIRESTORE_LITE = new InjectionToken<Firestore>(
	'Admin Firestore Lite',
);
interface LiteReadMethods {
	collection: typeof collection;
	doc: typeof doc;
	query: typeof query;
	getDoc: typeof getDoc;
	getDocs: typeof getDocs;
}
export const ADMIN_LITE_READ_METHODS = new InjectionToken<LiteReadMethods>(
	'Admin Lite read methods',
	{
		providedIn: 'root',
		factory: (): LiteReadMethods => ({
			collection,
			doc,
			query,
			getDoc,
			getDocs,
		}),
	},
);

export interface AdminReadCollection<T> {
	read(
		documentId: string,
		idField?: Extract<keyof T, string>,
	): Observable<T | undefined>;
	readMany(
		constraints?: QueryConstraint[],
		idField?: Extract<keyof T, string>,
	): Observable<T[]>;
}

/** Server reads only. Each subscription fetches once and completes. */
@Injectable()
export class AdminReadRepository {
	private readonly firestore = inject(ADMIN_FIRESTORE_LITE);
	private readonly methods = inject(ADMIN_LITE_READ_METHODS);

	public collection<T>(path: string): AdminReadCollection<T> {
		const { doc, collection, getDoc, getDocs, query } = this.methods;
		const record = (
			item: { data(): unknown; id: string }, idField?: Extract<keyof T, string>,
		): T => ({ ...(item.data() as T), ...(idField ? { [idField]: item.id } : {}) });
		return {
			read: (id, idField) => defer(() => getDoc(doc(this.firestore, path, id))).pipe(
				map((snapshot) => snapshot.exists() ? record(snapshot, idField) : undefined),
			),
			readMany: (constraints = [], idField) => defer(() =>
				getDocs(query(collection(this.firestore, path), ...constraints)),
			).pipe(map(({ docs }) => docs.map((item) => record(item, idField)))),
		};
	}
}
