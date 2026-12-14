import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { calculateRegistrationStats } from './registrations';
import { getZonedDateParts } from '../models';
import type {
	CheckIn,
	CheckInStats,
	Registration,
	CheckInAggregatedStats,
	CheckInDateTimeCount,
} from '../models';
import { SHOP_TIME_ZONE } from './runtime-config';

export function buildCheckIn(
	record: Partial<Registration>,
	modified: boolean,
	registrationCode = record.qrcode,
): CheckIn & { stats: CheckInStats } {
	return {
		checkInDateTime: new Date(),
		customerId: record.uid,
		inStats: true,
		registrationCode,
		stats: calculateRegistrationStats(record, modified),
	};
}

export function aggregateCheckIn(snapshot: DocumentSnapshot, checkIn: CheckIn): CheckInAggregatedStats {
	const current = snapshot.exists ? snapshot.data() as CheckInAggregatedStats : undefined;
	return addCheckInToAggregatedStats(current, checkIn);
}

export const addCheckInToAggregatedStats = (
	current: CheckInAggregatedStats | undefined,
	checkIn: CheckIn,
	now = new Date(),
): CheckInAggregatedStats => {
	if (!checkIn.checkInDateTime || !checkIn.stats) {
		throw new Error('Cannot aggregate an incomplete check-in record.');
	}

	const local = checkInHour(checkIn.checkInDateTime);
	const dateTimeCount = [...(current?.dateTimeCount ?? [])];
	const index = dateTimeCount.findIndex((entry) => {
		if (entry.hour !== local.hour) return false;
		if (entry.dateKey) return entry.dateKey === local.dateKey;
		return local.month === 12 && entry.date === local.day;
	});
	const updated = countVisit(local, checkIn, dateTimeCount[index]);
	if (index < 0) dateTimeCount.push(updated);
	else dateTimeCount[index] = updated;
	return { lastUpdated: now, dateTimeCount };
};

export function checkInHour(date: Date): {
	year: number; month: number; day: number; hour: number; dateKey: string;
} {
	const { year, month, day, hour } = getZonedDateParts(date, SHOP_TIME_ZONE);
	if (![year, month, day, hour].every(Number.isInteger)) {
		throw new Error('Could not determine the local check-in time.');
	}
	const dateKey = [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
	return { year, month, day, hour, dateKey };
}

// Incremental check-in and a full rebuild must count each visit the same way.
export function countVisit(
	{ dateKey, day, hour }: ReturnType<typeof checkInHour>,
	visit: { registrationCode?: string; stats?: Partial<CheckInStats> },
	current?: CheckInDateTimeCount,
): CheckInDateTimeCount & { dateKey: string } {
	return {
		...current, dateKey, date: day, hour,
		customerCount: (current?.customerCount ?? 0) + 1,
		childCount: (current?.childCount ?? 0) + (visit.stats?.children ?? 0),
		pregisteredCount: (current?.pregisteredCount ?? 0) + Number(visit.registrationCode !== 'onsite'),
		modifiedCount: (current?.modifiedCount ?? 0) + Number(Boolean(visit.stats?.modifiedAtCheckIn)),
	};
}
