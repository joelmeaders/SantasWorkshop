import type { Timestamp } from 'firebase-admin/firestore';
import { COLLECTION_SCHEMA, type CheckIn, type CheckInAggregatedStats } from '../models';
import admin from '../firebase-admin';
import { addCheckInToAggregatedStats } from '../utility/checkin-stats';
import { createFunctionLogger } from '../utility/observability';
import { getStatsDocumentId } from '../utility/runtime-config';

const log = createFunctionLogger('scheduledCheckInStats');
type StoredCheckIn = Omit<CheckIn, 'checkInDateTime'> & { checkInDateTime: Timestamp };

export default async function scheduledCheckInStats(): Promise<string> {
	const db = admin.firestore();
	const checkins = db.collection(COLLECTION_SCHEMA.checkins);
	const { docs } = await checkins.where('inStats', '==', false).get();
	if (!docs.length) return 'No checkins';

	const statsRef = db.collection(COLLECTION_SCHEMA.stats).doc(getStatsDocumentId('checkin'));
	const batchSize = 499;
	let processed = 0;
	for (let start = 0; start < docs.length; start += batchSize) {
		const refs = docs.slice(start, start + batchSize).map(({ id }) => checkins.doc(id));
		processed += await db.runTransaction(async (transaction) => {
			const [stats, ...snapshots] = await Promise.all([
				transaction.get(statsRef), ...refs.map((ref) => transaction.get(ref)),
			]);
			let next = stats.exists ? stats.data() as CheckInAggregatedStats : undefined;
			let count = 0;
			for (const [index, snapshot] of snapshots.entries()) {
				if (!snapshot.exists) continue;
				const stored = snapshot.data() as StoredCheckIn;
				if (stored.inStats !== false) continue;
				next = addCheckInToAggregatedStats(next, {
					...stored, checkInDateTime: stored.checkInDateTime.toDate(),
				});
				transaction.set(refs[index], { inStats: true }, { merge: true });
				count++;
			}
			if (count && next) transaction.set(statsRef, next, { merge: false });
			return count;
		});
		log.info('Processed check-in stats batch', { processed });
	}
	log.info('Updated check-in stats document', { processed });
	return 'Reset Checkins';
}
