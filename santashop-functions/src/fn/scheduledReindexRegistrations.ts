import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type Registration, type RegistrationSearchIndex } from '../models';
import { createFunctionLogger } from '../utility/observability';
import { searchIndex } from '../utility/registration-documents';

const log = createFunctionLogger('scheduledReindexRegistrations');

export default async function scheduledReindexRegistrations(): Promise<string> {
	const db = admin.firestore();
	const { docs } = await db.collection(COLLECTION_SCHEMA.registrations).get();
	if (!docs.length) return 'No registrations';

	const entries: RegistrationSearchIndex[] = [];
	for (const doc of docs) {
		const record = doc.data() as Registration;
		if (!record.registrationSubmittedOn || !record.uid || typeof record.firstName !== 'string'
			|| typeof record.lastName !== 'string' || typeof record.emailAddress !== 'string') continue;
		entries.push(searchIndex({ ...record, emailAddress: record.emailAddress.toLowerCase() }, record.uid));
	}

	const index = db.collection(COLLECTION_SCHEMA.registrationSearchIndex);
	const batchSize = 499;
	for (let start = 0; start < entries.length; start += batchSize) {
		const batch = entries.slice(start, start + batchSize);
		await db.runTransaction((transaction) => {
			for (const entry of batch) {
				transaction.set(index.doc(entry.customerId), entry, { merge: true });
			}
			return Promise.resolve();
		});
		log.info('Processed registration search index batch', { processed: start + batch.length });
	}
	return 'Updated index';
}
