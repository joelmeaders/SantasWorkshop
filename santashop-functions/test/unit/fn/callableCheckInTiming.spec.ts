import type { CallableRequest } from 'firebase-functions/v2/https';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	collection: vi.fn(),
	get: vi.fn(),
	doc: vi.fn(),
}));

vi.mock('../../../src/firebase-admin', () => ({
	default: { firestore: () => ({ collection: mocks.collection }) },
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

describe('callableCheckInTiming', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.collection.mockReturnValue({ doc: mocks.doc });
		mocks.doc.mockReturnValue({ get: mocks.get });
	});

	it('rejects check-in-only callers and archived years before any reads', async () => {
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

	it('reads only the saved summary, without recomputing or returning other stats', async () => {
		const snapshot = {
			calculatedAt: '2026-12-13T06:59:00.000Z',
			paired: 4,
			walkIns: 1,
			unpaired: 0,
			buckets: [0, 0, 4, 0, 0],
			days: [],
		};
		const getField = vi.fn().mockReturnValue(snapshot);
		mocks.get.mockResolvedValue({ get: getField });
		await expect(
			callableCheckInTiming(request(['admin'])),
		).resolves.toEqual(snapshot);
		expect(mocks.collection).toHaveBeenCalledExactlyOnceWith('stats');
		expect(mocks.doc).toHaveBeenCalledExactlyOnceWith(
			'registration-' + PROGRAM_YEAR,
		);
		expect(getField).toHaveBeenCalledExactlyOnceWith('checkInTiming');
	});

	it('returns no report before the first overnight calculation', async () => {
		mocks.get.mockResolvedValue({ get: () => undefined });
		await expect(
			callableCheckInTiming(request(['admin'])),
		).resolves.toBeNull();
	});
});
