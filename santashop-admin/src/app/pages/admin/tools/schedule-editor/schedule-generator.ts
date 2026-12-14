import { calendarDateKey, createZonedDate, isClockHour, type DateTimeSlot } from '@santashop/models';

export interface ScheduleGenerationRequest {
	programYear: number;
	dates: Date[];
	capacity: number;
	startHour: number;
	endHour: number;
	enabled?: boolean;
}

function localKey(date: Date): string {
	return calendarDateKey({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
}

export function parseLocalDateInput(value: string): Date {
	const [year, month, day] = value.split('-').map(Number);
	const date = new Date(year, month - 1, day);
	if (!year || !month || !day || localKey(date) !== value) throw new Error('Invalid date input. Expected yyyy-mm-dd.');
	return date;
}

export function buildDateRange(start: Date, end: Date): Date[] {
	const current = new Date(start.getFullYear(), start.getMonth(), start.getDate());
	if (current > end) throw new Error('Start date must be on or before end date.');
	const dates: Date[] = [];
	while (current <= end) {
		dates.push(new Date(current));
		current.setDate(current.getDate() + 1);
	}
	return dates;
}

export function createHourlyScheduleSlots({
	dates, programYear, capacity, startHour, endHour, enabled = true,
}: ScheduleGenerationRequest): DateTimeSlot[] {
	if (!dates.length) throw new TypeError('At least one date is required.');
	if (!Number.isInteger(programYear)) throw new TypeError('Program year must be a whole number.');
	if (!Number.isInteger(capacity) || capacity < 0) throw new TypeError('Capacity must be zero or greater.');
	if (!isClockHour(startHour)) throw new TypeError('Start hour must be between 0 and 23.');
	if (!isClockHour(endHour)) throw new TypeError('End hour must be between 0 and 23.');
	if (startHour > endHour) throw new TypeError('Start hour must be before or equal to end hour.');

	const slots: DateTimeSlot[] = [];
	for (const date of [...new Set(dates.map(localKey))].sort((a, b) => a.localeCompare(b))) {
		for (let hour = startHour; hour <= endHour; hour++) {
			slots.push({ programYear, dateTime: createZonedDate(date, hour), maxSlots: capacity, slotsReserved: 0, enabled });
		}
	}
	return slots;
}
