import type { Query, QueryDocumentSnapshot, Transaction } from 'firebase-admin/firestore';

/** Page by the full snapshot so equal sort values don't skip documents. Stop reading when the consumer exits. */
export async function* queryPages(
	source: Query, size: number, transaction?: Transaction,
): AsyncGenerator<QueryDocumentSnapshot[]> {
	const first = source.limit(size);
	let query = first;
	for (;;) {
		const { docs } = transaction ? await transaction.get(query) : await query.get();
		if (!docs.length) return;
		yield docs;
		if (docs.length < size) return;
		query = first.startAfter(docs[docs.length - 1]);
	}
}
