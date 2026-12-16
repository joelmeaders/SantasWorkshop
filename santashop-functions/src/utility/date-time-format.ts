import type { Timestamp } from 'firebase-admin/firestore';
import type { CustomerLanguage } from '@santashop/models';
import { SHOP_TIME_ZONE } from './runtime-config';

type TimestampLike = Pick<Timestamp, 'toDate'>;

export type DateTimeValue = Date | string | TimestampLike;

/** Accept only native dates and Firestore timestamps for persisted operational timestamps. */
export function storedDate(value: unknown): Date | undefined {
	if (value instanceof Date) return value;
	if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
		const date: unknown = value.toDate();
		if (date instanceof Date) return date;
	}
	return undefined;
}

/** Request payloads and historical exports can also contain date strings. */
export function readDateTime(value: unknown): Date | undefined {
	const date = typeof value === 'string' ? new Date(value) : storedDate(value);
	return date && Number.isFinite(date.getTime()) ? date : undefined;
}

export function normalizeDateTime(value: DateTimeValue): Date {
	if (value instanceof Date) return value;
	return typeof value === 'object' && value !== null && 'toDate' in value ? value.toDate() : new Date(value);
}

export const formatRegistrationDateTime = (
	value: DateTimeValue,
	language: CustomerLanguage = 'en',
): string =>
	new Intl.DateTimeFormat(language === 'es' ? 'es-US' : 'en-US', {
		timeZone: SHOP_TIME_ZONE,
		weekday: 'long',
		month: 'long',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
	}).format(normalizeDateTime(value));
