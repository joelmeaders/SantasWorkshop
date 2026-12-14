import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, getZonedDateKey, type User, type UserStats } from '../models';
import { createFunctionLogger } from '../utility/observability';
import { getStatsDocumentId, PROGRAM_YEAR, SHOP_TIME_ZONE } from '../utility/runtime-config';
import { mergeDailyProfileCounts, readStatsDate } from '../utility/reporting-stats';

const log = createFunctionLogger('scheduledUserStats');

function increment(counts: Map<string, number>, key: string): void {
	counts.set(key, (counts.get(key) ?? 0) + 1);
}

export default async function scheduledUserStats(): Promise<void> {
	const db = admin.firestore();
	const { docs } = await db.collection(COLLECTION_SCHEMA.users).get();
	const now = new Date();
	const daily = new Map<string, number>();
	const zips = new Map<string, number>();
	const referrals = new Map<string, number>();
	let signupDatesUnavailable = 0;
	let signupDatesOutsideProgramYear = 0;
	for (const doc of docs) {
		const { zipCode, referredBy } = doc.data() as User;
		increment(zips, String(zipCode ?? '').trim().slice(0, 5) || 'Unknown');
		const referral = typeof referredBy === 'string' ? referredBy.trim() : '';
		increment(referrals, referral || 'Unknown');

		const createdAt = readStatsDate(doc.createTime);
		if (!createdAt || createdAt > now) {
			signupDatesUnavailable++;
			continue;
		}
		const dateKey = getZonedDateKey(createdAt, SHOP_TIME_ZONE);
		if (dateKey.startsWith(`${PROGRAM_YEAR}-`)) increment(daily, dateKey);
		else signupDatesOutsideProgramYear++;
	}

	const stats: UserStats = {
		schemaVersion: 2, calculatedAt: now, programYear: PROGRAM_YEAR,
		population: 'all-users', signupCoverage: 'observed-profile-records',
		signupDatesUnavailable, signupDatesOutsideProgramYear, totalUsers: docs.length,
		zipCodeCount: Array.from(zips, ([zip, count]) => ({ zip, count })),
		referrerCount: Array.from(referrals, ([referrer, count]) => ({ referrer, count })),
	};
	const observed = Array.from(daily, ([dateKey, count]) => ({ dateKey, count }));
	const ref = db.collection(COLLECTION_SCHEMA.stats).doc(getStatsDocumentId('user'));
	await db.runTransaction(async (transaction) => {
		const previous = (await transaction.get(ref)).data() as UserStats | undefined;
		const dailySignups = mergeDailyProfileCounts(previous?.dailySignups, observed);
		transaction.set(ref, { ...stats, dailySignups }, { merge: false });
	});
	log.info('Updated user stats document', {
		totalUsers: docs.length, zipCodeBucketCount: zips.size, referrerBucketCount: referrals.size,
	});
}
