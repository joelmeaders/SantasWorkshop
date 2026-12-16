import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type DateTimeSlot, type ScheduleStats } from '../models';
import { createFunctionLogger } from '../utility/observability';
import { queryPages } from '../utility/query-pages';
import { getStatsDocumentId, PROGRAM_YEAR } from '../utility/runtime-config';

const log = createFunctionLogger('reconcileAppointmentCounters');
const COUNTER_CONCURRENCY = 10;
type StoredSlot = DateTimeSlot & { id: string };

export default async function scheduledDateTimeSlotCounters(): Promise<string> {
	const db = admin.firestore();
	const query = db.collection(COLLECTION_SCHEMA.dateTimeSlots).where('programYear', '==', PROGRAM_YEAR);
	const slots: StoredSlot[] = [];
	for await (const page of queryPages(query, 50)) {
		for (const doc of page) slots.push({ ...(doc.data() as DateTimeSlot), id: doc.id });
	}
	if (!slots.length) return 'No date time slots';

	const dateTimeCounts: ScheduleStats['dateTimeCounts'] = [];
	// Bound concurrent aggregation reads and keep the same order as the schedule.
	for (let start = 0; start < slots.length; start += COUNTER_CONCURRENCY) {
		const group = slots.slice(start, start + COUNTER_CONCURRENCY);
		dateTimeCounts.push(...await Promise.all(group.map(reconcileSlot)));
	}
	const stats: ScheduleStats = { dateTimeCounts, schemaVersion: 2, programYear: PROGRAM_YEAR, calculatedAt: new Date() };
	await db.collection(COLLECTION_SCHEMA.stats).doc(getStatsDocumentId('schedule')).set(stats, { merge: true });
	log.info('Updated schedule stats from date time slot counters', { slotCount: slots.length });
	return 'Updated date time slots';
}

async function reconcileSlot({ id: slotId, dateTime, slotsReserved }: StoredSlot): Promise<{ dateTime: Date; count: number }> {
	const db = admin.firestore();
	const snapshot = await db.collection(COLLECTION_SCHEMA.registrations)
		.where('registrationSubmittedOn', '!=', '')
		.where('dateTimeSlot.id', '==', slotId)
		.count().get();
	const { count } = snapshot.data();
	log.info('Evaluated date time slot reservation count', {
		slotId, registrationCount: count, previousSlotsReserved: slotsReserved,
	});
	// Only the operator changes enabled. Consumers derive availability from current capacity.
	if (count !== slotsReserved) {
		await db.collection(COLLECTION_SCHEMA.dateTimeSlots).doc(slotId).update({ slotsReserved: count, lastUpdated: new Date() });
	}
	return { dateTime, count };
}
