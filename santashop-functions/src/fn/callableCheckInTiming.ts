import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { Timestamp } from 'firebase-admin/firestore';
import type { CheckInTimingReport } from '@santashop/models';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA } from '../models';
import { isAdminToken } from '../utility/capabilities';
import { PROGRAM_YEAR, SHOP_TIME_ZONE } from '../utility/runtime-config';
import {
	summarizeCheckInTiming,
	type TimingPair,
} from '../utility/check-in-timing';

const MAX_CHECK_INS = 10_000;
const BOOKING_READ_BATCH = 250;

export default async function callableCheckInTiming(
	request: CallableRequest<{ year: number }>,
): Promise<CheckInTimingReport> {
	if (!isAdminToken(request.auth?.token)) {
		throw new HttpsError(
			'permission-denied',
			'Administrator access is required.',
		);
	}
	if (request.data?.year !== PROGRAM_YEAR) {
		throw new HttpsError(
			'invalid-argument',
			'Only the current program year is available.',
		);
	}
	const db = admin.firestore();
	const checkIns = await db
		.collection(COLLECTION_SCHEMA.checkins)
		.select('checkInDateTime', 'registrationCode')
		.limit(MAX_CHECK_INS + 1)
		.get();
	if (checkIns.size > MAX_CHECK_INS) {
		throw new HttpsError(
			'resource-exhausted',
			'The current check-in report exceeds its read limit.',
		);
	}

	const localYear = new Intl.DateTimeFormat('en', {
		timeZone: SHOP_TIME_ZONE,
		year: 'numeric',
	});
	const pairs: TimingPair[] = [];
	const scheduled: Array<{ id: string; code: string; checkedIn: Date }> = [];
	for (const checkIn of checkIns.docs) {
		const checkedIn = storedDate(checkIn.get('checkInDateTime'));
		if (checkedIn && localYear.format(checkedIn) !== String(PROGRAM_YEAR))
			continue;
		const code = checkIn.get('registrationCode');
		if (code === 'onsite') {
			pairs.push({ kind: 'walkIn' });
		} else if (
			!checkedIn ||
			typeof code !== 'string' ||
			code.length === 0
		) {
			pairs.push({ kind: 'unpaired' });
		} else {
			scheduled.push({ id: checkIn.id, code, checkedIn });
		}
	}

	for (
		let offset = 0;
		offset < scheduled.length;
		offset += BOOKING_READ_BATCH
	) {
		const batch = scheduled.slice(offset, offset + BOOKING_READ_BATCH);
		const bookings = await db.getAll(
			...batch.map(({ id }) =>
				db.collection(COLLECTION_SCHEMA.registrations).doc(id),
			),
			{
				fieldMask: [
					'dateTimeSlot.dateTime',
					'qrcode',
					'registrationSubmittedOn',
					'cancelledOn',
				],
			},
		);
		const byId = new Map(bookings.map((doc) => [doc.id, doc]));
		for (const checkIn of batch) {
			const booking = byId.get(checkIn.id);
			const appointment = storedDate(
				booking?.get('dateTimeSlot.dateTime'),
			);
			const submitted = storedDate(
				booking?.get('registrationSubmittedOn'),
			);
			if (
				!appointment ||
				!submitted ||
				booking?.get('qrcode') !== checkIn.code ||
				booking?.get('cancelledOn') ||
				localYear.format(appointment) !== String(PROGRAM_YEAR) ||
				submitted > checkIn.checkedIn
			) {
				pairs.push({ kind: 'unpaired' });
				continue;
			}
			pairs.push({
				kind: 'paired',
				appointment,
				checkedIn: checkIn.checkedIn,
			});
		}
	}
	return summarizeCheckInTiming(pairs, SHOP_TIME_ZONE);
}

function storedDate(value: unknown): Date | undefined {
	return value instanceof Timestamp ? value.toDate() : undefined;
}
