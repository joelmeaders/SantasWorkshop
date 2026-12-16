import admin from '../firebase-admin';
import {
	AgeGroup, COLLECTION_SCHEMA, type AgeGroupBreakdown, type Registration, type RegistrationDateTimeStats,
	type RegistrationStats, type ZipCodeCount,
} from '../models';
import { normalizeDateTime } from '../utility/date-time-format';
import { collectCheckInTiming, summarizeCheckInTiming } from '../utility/check-in-timing';
import { createFunctionLogger } from '../utility/observability';
import { getStatsDocumentId, PROGRAM_YEAR, SHOP_TIME_ZONE } from '../utility/runtime-config';
import { appendDailyRegistrationSnapshot, calculateOperationalStats, readStatsDate } from '../utility/reporting-stats';

const log = createFunctionLogger('scheduledRegistrationStats');
const ageKeys = new Map<AgeGroup, keyof AgeGroupBreakdown>([
	[AgeGroup.age02, 'age02'], [AgeGroup.age35, 'age35'],
	[AgeGroup.age68, 'age68'], [AgeGroup.age911, 'age911'],
]);
const ageCounts = (): AgeGroupBreakdown => ({ total: 0, age02: 0, age35: 0, age68: 0, age911: 0 });

// A malformed legacy value never compared equal to another one in the original report.
const bucketKey = (value: number): number | symbol => Number.isNaN(value) ? Symbol() : value;

function demographics(records: Registration[]): Pick<RegistrationStats, 'dateTimeCount' | 'zipCodeCount'> {
	const appointments = new Map<number | symbol, RegistrationDateTimeStats>();
	const zipCodes = new Map<number | symbol, ZipCodeCount>();
	for (const record of records) {
		const children = record.children ?? [];
		if (record.zipCode != null) {
			const zip = Number.parseInt(record.zipCode.toString().slice(0, 5));
			const key = bucketKey(zip);
			const entry = zipCodes.get(key) ?? { zip, count: 0, childCount: 0 };
			entry.count++;
			entry.childCount += children.length;
			zipCodes.set(key, entry);
		}
		const value = record.dateTimeSlot?.dateTime;
		if (!value) {
			log.warn('Skipping registration without a date time slot in stats job', { uid: record.uid ?? null });
			continue;
		}
		const dateTime = normalizeDateTime(value);
		const key = bucketKey(dateTime.getTime());
		const entry = appointments.get(key) ?? {
			dateTime, count: 0, childCount: 0,
			stats: { infants: ageCounts(), girls: ageCounts(), boys: ageCounts() },
		};
		entry.count++;
		entry.childCount += children.length;
		for (const { toyType, ageGroup } of children) {
			if (!toyType || !ageGroup || !Object.hasOwn(entry.stats, toyType)) continue;
			const counts = entry.stats[toyType];
			counts.total++;
			const ageKey = ageKeys.get(ageGroup);
			if (ageKey) counts[ageKey]++;
		}
		appointments.set(key, entry);
	}
	return { dateTimeCount: [...appointments.values()], zipCodeCount: [...zipCodes.values()] };
}

export default async function scheduledRegistrationStats(): Promise<void> {
	const db = admin.firestore();
	const [registrations, checkins, cancellations] = await Promise.all([
		db.collection(COLLECTION_SCHEMA.registrations).where('programYear', '==', PROGRAM_YEAR).get(),
		db.collection(COLLECTION_SCHEMA.checkins).get(),
		db.collection(COLLECTION_SCHEMA.cancellations).where('programYear', '==', PROGRAM_YEAR).get(),
	]);
	const now = new Date();
	const records = registrations.docs.map((doc) => ({ id: doc.id, data: doc.data() as Registration }));
	const { pairs, checkedInIds } = collectCheckInTiming(checkins.docs, records, PROGRAM_YEAR, SHOP_TIME_ZONE, now);
	const timing = pairs.length
		? { ...summarizeCheckInTiming(pairs, SHOP_TIME_ZONE), calculatedAt: now.toISOString() } : undefined;
	const cancellationCount = cancellations.docs.filter((doc) => {
		const data = doc.data();
		const cancelledOn = readStatsDate(data['cancelledOn']);
		return data['programYear'] === PROGRAM_YEAR && cancelledOn && cancelledOn <= now;
	}).length;
	const operational = calculateOperationalStats(records, checkedInIds, cancellationCount, PROGRAM_YEAR, SHOP_TIME_ZONE, now);

	// Keep the original submitted-registration population even when legacy dates cannot be parsed.
	const submitted = records.map(({ data }) => data).filter((record) =>
		record.programYear === PROGRAM_YEAR && record.registrationSubmittedOn != null &&
		(record.registrationSubmittedOn as unknown) !== '');
	const stats: RegistrationStats = {
		schemaVersion: 2, calculatedAt: now, programYear: PROGRAM_YEAR,
		operational, completedRegistrations: submitted.length, ...demographics(submitted),
	};

	const ref = db.collection(COLLECTION_SCHEMA.stats).doc(getStatsDocumentId('registration'));
	await db.runTransaction(async (transaction) => {
		const previous = (await transaction.get(ref)).data() as RegistrationStats | undefined;
		// An empty source after the annual reset must not erase the last summary.
		const checkInTiming = timing ?? previous?.checkInTiming;
		transaction.set(ref, {
			...stats,
			...(checkInTiming ? { checkInTiming } : {}),
			dailySnapshots: appendDailyRegistrationSnapshot(previous?.dailySnapshots, operational, PROGRAM_YEAR, SHOP_TIME_ZONE, now),
		}, { merge: false });
	});
	log.info('Updated registration stats document', {
		completedRegistrations: submitted.length,
		dateTimeBucketCount: stats.dateTimeCount.length,
		zipCodeBucketCount: stats.zipCodeCount.length,
	});
}
