import { Timestamp } from 'firebase/firestore/lite';

export const MAX_BIRTHDATE = (
	programYear = new Date().getFullYear(),
): Date => new Date(programYear, 11, 31);

export const MIN_BIRTHDATE = (
	programYear = new Date().getFullYear(),
): Date => new Date(programYear - 11, 0, 1);

export const dateToTimestamp = (date: Date = new Date()): Timestamp =>
	Timestamp.fromDate(date);

/**
 * Serialize a calendar date without changing its day for the user's timezone.
 * Firestore birth dates stored at exact UTC midnight retain their UTC day.
 */
export const dateToCalendarString = (date: Date): string => {
	if (Number.isNaN(date.getTime())) throw new RangeError('Invalid time value');

	const isUtcMidnight =
		date.getUTCHours() === 0 &&
		date.getUTCMinutes() === 0 &&
		date.getUTCSeconds() === 0 &&
		date.getUTCMilliseconds() === 0;
	const year = isUtcMidnight ? date.getUTCFullYear() : date.getFullYear();
	const month =
		(isUtcMidnight ? date.getUTCMonth() : date.getMonth()) + 1;
	const day = isUtcMidnight ? date.getUTCDate() : date.getDate();

	return `${year.toString().padStart(4, '0')}-${month
		.toString()
		.padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
};

// The wire value may still be a Firestore timestamp even on a field declared as Date.
export const timestampToDate = (value: Date | Pick<Timestamp, 'toDate'>): Date =>
	value instanceof Date ? value : value.toDate();

export const yyyymmddToLocalDate = (isoString: string): Date => {
	const [year, month, day] = isoString.split('-').map(Number);
	return new Date(year, month - 1, day);
};

export { ageOn as getAgeFromDate } from '@santashop/models';
