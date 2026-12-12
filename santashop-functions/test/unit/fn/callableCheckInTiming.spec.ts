import { Timestamp } from 'firebase-admin/firestore';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	collection: vi.fn(),
	select: vi.fn(),
	limit: vi.fn(),
	get: vi.fn(),
	getAll: vi.fn(),
	doc: vi.fn(),
}));
vi.mock('../../../src/firebase-admin', () => ({
	default: {
		firestore: () => ({
			collection: mocks.collection,
			getAll: mocks.getAll,
		}),
	},
}));
import callableCheckInTiming from '../../../src/fn/callableCheckInTiming';
import { PROGRAM_YEAR } from '../../../src/utility/runtime-config';

function request(
	roles: string[],
	year = PROGRAM_YEAR,
): CallableRequest<{ year: number }> {
	return {
		data: { year },
		auth: { uid: 'staff', token: { roles } },
	} as CallableRequest<{ year: number }>;
}

function document(id: string, fields: Record<string, unknown>) {
	return { id, get: (key: string): unknown => fields[key] };
}

describe('callableCheckInTiming', () => {
	it('rejects a check-in-only caller and archived years before any reads', async () => {
		await expect(
			callableCheckInTiming(request(['checkin'])),
		).rejects.toMatchObject({
			code: 'permission-denied',
		});
		await expect(
			callableCheckInTiming(request(['admin'], PROGRAM_YEAR - 1)),
		).rejects.toMatchObject({
			code: 'invalid-argument',
		});
		expect(mocks.collection).not.toHaveBeenCalled();
	});

	it('bounds the projected check-in query and stops before reading any bookings above its cap', async () => {
		mocks.collection.mockReturnValue({
			select: mocks.select,
			doc: mocks.doc,
		});
		mocks.select.mockReturnValue({ limit: mocks.limit });
		mocks.limit.mockReturnValue({ get: mocks.get });
		mocks.get.mockResolvedValue({ size: 10001 });
		await expect(
			callableCheckInTiming(request(['admin'])),
		).rejects.toMatchObject({
			code: 'resource-exhausted',
		});
		expect(mocks.select).toHaveBeenCalledWith(
			'checkInDateTime',
			'registrationCode',
		);
		expect(mocks.limit).toHaveBeenCalledWith(10001);
		expect(mocks.getAll).not.toHaveBeenCalled();
	});

	it('returns only totals, excludes walk-ins from the join and does not guess a missing or changed booking', async () => {
		const at = (time: string): Timestamp =>
			Timestamp.fromDate(new Date(PROGRAM_YEAR + '-12-' + time + ':00Z'));
		const visitedAt = at('12T17:10');
		const checkIns = [
			document('paired', {
				checkInDateTime: visitedAt,
				registrationCode: 'QR1',
			}),
			document('changed', {
				checkInDateTime: visitedAt,
				registrationCode: 'OLD',
			}),
			document('walk-in', {
				checkInDateTime: visitedAt,
				registrationCode: 'onsite',
			}),
			document('incomplete', { registrationCode: 'QR2' }),
		];
		mocks.collection.mockReturnValue({
			select: mocks.select,
			doc: mocks.doc,
		});
		mocks.select.mockReturnValue({ limit: mocks.limit });
		mocks.limit.mockReturnValue({ get: mocks.get });
		mocks.get.mockResolvedValue({ size: checkIns.length, docs: checkIns });
		mocks.doc.mockImplementation((id: string) => id);
		mocks.getAll.mockResolvedValue([
			document('paired', {
				qrcode: 'QR1',
				'dateTimeSlot.dateTime': at('12T17:00'),
				registrationSubmittedOn: at('01T17:00'),
			}),
			document('changed', {
				qrcode: 'NEW',
				'dateTimeSlot.dateTime': at('12T17:00'),
				registrationSubmittedOn: at('01T17:00'),
			}),
		]);
		await expect(
			callableCheckInTiming(request(['admin'])),
		).resolves.toEqual({
			paired: 1,
			walkIns: 1,
			unpaired: 2,
			buckets: [0, 0, 0, 1, 0],
			days: [
				{
					date: PROGRAM_YEAR + '-12-12',
					paired: 1,
					early: 0,
					onTime: 0,
					late: 1,
					meanMinutes: 10,
				},
			],
		});
		expect(mocks.getAll).toHaveBeenCalledExactlyOnceWith(
			'paired',
			'changed',
			{
				fieldMask: [
					'dateTimeSlot.dateTime',
					'qrcode',
					'registrationSubmittedOn',
					'cancelledOn',
				],
			},
		);
	});
});
