import type { CheckInTimingReport } from '@santashop/models';
import type { Registration } from '../models';
import { readStatsDate } from './reporting-stats';

export type TimingPair =
	| { kind: 'walkIn' | 'unpaired' }
	| { kind: 'paired'; appointment: Date; checkedIn: Date };

export function collectCheckInTiming(
	checkIns: readonly { id: string; data(): Record<string, unknown> }[],
	registrations: readonly { id: string; data: Registration }[],
	programYear: number,
	timeZone: string,
	now: Date,
): { pairs: TimingPair[]; checkedInIds: Set<string> } {
	const checkedInIds = new Set<string>();
	const localYear = new Intl.DateTimeFormat('en', {
		timeZone,
		year: 'numeric',
	});
	const year = String(programYear);
	const bookings = new Map(registrations.map(({ id, data }) => [id, data]));
	const pairs: TimingPair[] = [];
	for (const checkIn of checkIns) {
		const data = checkIn.data();
		const checkedIn = readStatsDate(data['checkInDateTime']);
		if (
			checkedIn &&
			(checkedIn > now || localYear.format(checkedIn) !== year)
		) {
			continue;
		}
		const code = data['registrationCode'];
		if (code === 'onsite') {
			pairs.push({ kind: 'walkIn' });
			continue;
		}
		if (checkedIn) checkedInIds.add(checkIn.id);
		const booking = bookings.get(checkIn.id);
		const appointment = readStatsDate(booking?.dateTimeSlot?.dateTime);
		const submitted = readStatsDate(booking?.registrationSubmittedOn);
		if (
			!checkedIn ||
			!appointment ||
			!submitted ||
			typeof code !== 'string' ||
			!code ||
			booking?.qrcode !== code ||
			booking?.cancelledOn ||
			localYear.format(appointment) !== year ||
			submitted > checkedIn
		) {
			pairs.push({ kind: 'unpaired' });
			continue;
		}
		pairs.push({ kind: 'paired', appointment, checkedIn });
	}
	return { pairs, checkedInIds };
}

export function summarizeCheckInTiming(
	pairs: TimingPair[],
	timeZone: string,
): CheckInTimingReport {
	const days = new Map<
		string,
		Omit<CheckInTimingReport['days'][number], 'meanMinutes'> & {
			sumMinutes: number;
		}
	>();
	const localDay = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	});
	const buckets = [0, 0, 0, 0, 0];
	let walkIns = 0;
	let unpaired = 0;
	let paired = 0;
	for (const pair of pairs) {
		if (pair.kind === 'walkIn') {
			walkIns++;
			continue;
		}
		if (pair.kind !== 'paired') {
			unpaired++;
			continue;
		}
		paired++;
		const date = localDay.format(pair.appointment);
		const minutes =
			(pair.checkedIn.getTime() - pair.appointment.getTime()) / 60_000;
		const day = days.get(date) ?? {
			date,
			paired: 0,
			early: 0,
			onTime: 0,
			late: 0,
			sumMinutes: 0,
		};
		day.paired++;
		day.sumMinutes += minutes;
		if (minutes < -5) day.early++;
		else if (minutes <= 5) day.onTime++;
		else day.late++;
		const bucket =
			minutes < -30
				? 0
				: minutes < -5
					? 1
					: minutes <= 5
						? 2
						: minutes <= 30
							? 3
							: 4;
		buckets[bucket]++;
		days.set(date, day);
	}
	return {
		paired,
		walkIns,
		unpaired,
		buckets,
		days: [...days.values()]
			.map(({ sumMinutes, ...day }) => ({
				...day,
				meanMinutes:
					Math.round((sumMinutes / day.paired) * 10) / 10 || 0,
			}))
			.sort((left, right) => left.date.localeCompare(right.date)),
	};
}
