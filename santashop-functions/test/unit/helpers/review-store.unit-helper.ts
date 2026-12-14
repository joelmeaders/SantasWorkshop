import {
	DocumentReference,
	FieldValue,
	Query,
	type DocumentData,
	type DocumentSnapshot,
	type QuerySnapshot,
	type Transaction,
} from 'firebase-admin/firestore';
import { vi } from 'vitest';
import admin from '../../../src/firebase-admin';

// Use real document paths. Query results are supplied by the test, without emulating indexes.
export function reviewStore() {
	const db = admin.firestore();
	const records = new Map<string, DocumentData>();
	const snapshot = (ref: DocumentReference) => {
		const data = records.get(ref.path);
		return {
			ref,
			id: ref.id,
			exists: !!data,
			updateTime: data && { seconds: 42, nanoseconds: 1 },
			data: () => data,
			get: (field: string) =>
				field.split('.').reduce((value, key) => value?.[key], data),
		};
	};
	const getAll = async (...refs: DocumentReference[]) => refs.map(snapshot);
	vi.spyOn(db, 'getAll').mockImplementation(getAll as typeof db.getAll);
	vi.spyOn(DocumentReference.prototype, 'get').mockImplementation(
		async function (this: DocumentReference) {
			return snapshot(this) as DocumentSnapshot;
		},
	);
	const query = vi
		.spyOn(Query.prototype, 'get')
		.mockRejectedValue(new Error('Unexpected query'));
	const page = (...paths: string[]): void => {
		query.mockResolvedValueOnce({
			docs: paths.map((path) => snapshot(db.doc(path))),
			size: paths.length,
		} as QuerySnapshot);
	};
	vi.spyOn(db, 'runTransaction').mockImplementation(async (run) => {
		const writes = new Map<string, DocumentData | undefined>();
		const set = (ref: DocumentReference, data: DocumentData): void => {
			writes.set(ref.path, data);
		};
		const tx = {
			get: async (ref: DocumentReference) => snapshot(ref),
			getAll,
			set,
			create: (ref: DocumentReference, data: DocumentData): void => {
				if (records.has(ref.path))
					throw new Error('Duplicate ' + ref.path);
				set(ref, data);
			},
			update: (ref: DocumentReference, patch: DocumentData): void => {
				if (!records.has(ref.path))
					throw new Error('Missing ' + ref.path);
				const data = { ...records.get(ref.path), ...patch };
				for (const [key, value] of Object.entries(patch))
					if (value === FieldValue.delete()) delete data[key];
				set(ref, data);
			},
			delete: (ref: DocumentReference) => writes.set(ref.path, undefined),
		};
		const result = await run(tx as unknown as Transaction);
		for (const [path, data] of writes) {
			if (data) records.set(path, data);
			else records.delete(path);
		}
		return result;
	});
	return { db, records, page };
}
