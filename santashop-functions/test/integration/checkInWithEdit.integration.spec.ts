import { beforeEach, describe, expect, it } from 'vitest';
import checkInWithEdit from '../../src/fn/checkInWithEdit';
import {
	COLLECTION_SCHEMA,
	type CheckInAggregatedStats,
	type CheckInRequest,
} from '@santashop/models';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { createRegistration } from '../fixtures/factories';
import {
	clearEmulatorData,
	getDocument,
	getCollectionCount,
	setDocument,
} from '../helpers/admin-emulator';
import { createCallableRequest } from '../helpers/callable-context';
import { PROGRAM_YEAR } from '../../src/utility/runtime-config';

describe.sequential('checkInWithEdit integration', () => {
	beforeEach(async () => {
		await clearEmulatorData();
	});

	it('stores the edited roster and keeps the saved ZIP code during check-in', async () => {
		await setDocument(
			COLLECTION_SCHEMA.registrations,
			'edited-user-1',
			createRegistration({
				uid: 'edited-user-1',
					zipCode: '80205',
				registrationSubmittedOn: new Date(),
			}),
		);
		const result = await checkInWithEdit(
			createCallableRequest(
				{
					registration: createRegistration({
						uid: 'edited-user-1',
						zipCode: '99999',
						registrationSubmittedOn: new Date(),
					}),
					inputMethod: 'manual',
				},
				{
					roles: ['admin', 'checkin'],
					uid: 'admin-user',
				},
			),
		);

		expect(result).toBe(1);
		expect(await getDocument(COLLECTION_SCHEMA.checkins, 'edited-user-1')).toMatchObject({
			stats: { children: 1, zipCode: '80205' },
		});
		expect(
			await getDocument<Record<string, unknown>>(
				COLLECTION_SCHEMA.editedRegistrations,
				'edited-user-1',
			),
		).toMatchObject({ uid: 'edited-user-1' });
		expect(
			await getDocument<Record<string, unknown>>(
				COLLECTION_SCHEMA.registrations,
				'edited-user-1',
			),
		).toMatchObject({ hasCheckedIn: true });
		expect(
			await getDocument<Record<string, unknown>>(
				COLLECTION_SCHEMA.stats,
				`checkin-${PROGRAM_YEAR}`,
			),
		).toMatchObject({
			dateTimeCount: [expect.objectContaining({ modifiedCount: 1 })],
		});
	});

	it('allows only one real Firestore transaction when check-in variants race', async () => {
		const registration = createRegistration({
			uid: 'checkin-race-user',
			registrationSubmittedOn: new Date(),
		});
		await setDocument(
			COLLECTION_SCHEMA.registrations,
			registration.uid!,
			registration,
		);
		const request = (
			inputMethod: 'camera' | 'manual',
		): CallableRequest<CheckInRequest> =>
			createCallableRequest(
				{
					registration: {
						...registration,
						zipCode: '99999',
						children: [
							...registration.children!,
							{ ...registration.children![0], id: 48, firstName: 'Second' },
						],
					},
					inputMethod,
				},
				{ roles: ['admin', 'checkin'], uid: `scanner-${inputMethod}` },
			);

		const outcomes = await Promise.allSettled([
			checkInWithEdit(request('manual')),
			(await import('../../src/fn/checkIn')).default(request('camera')),
		]);

		expect(
			outcomes.filter((outcome) => outcome.status === 'fulfilled'),
		).toHaveLength(1);
		const expectedChildren = outcomes[0].status === 'fulfilled' ? 2 : 1;
		expect(await getDocument(COLLECTION_SCHEMA.checkins, registration.uid!)).toMatchObject({
			customerId: registration.uid,
			stats: { children: expectedChildren, zipCode: registration.zipCode },
		});
		expect(
			outcomes.filter((outcome) => outcome.status === 'rejected'),
		).toHaveLength(1);
		const rejected = outcomes.find(
			(outcome): outcome is PromiseRejectedResult =>
				outcome.status === 'rejected',
		);
		expect(rejected?.reason).toMatchObject({
			code: 'already-exists',
			details: { disposition: 'duplicate-accidental' },
		});
		expect(await getCollectionCount(COLLECTION_SCHEMA.checkins)).toBe(1);
		expect(
			await getCollectionCount(
				COLLECTION_SCHEMA.registrationScanAttempts,
			),
		).toBe(1);
		const storedRegistration = await getDocument<Record<string, unknown>>(
			COLLECTION_SCHEMA.registrations,
			registration.uid!,
		);
		expect(storedRegistration).toMatchObject({ hasCheckedIn: true });
		const stats = await getDocument<CheckInAggregatedStats>(
			COLLECTION_SCHEMA.stats,
			`checkin-${PROGRAM_YEAR}`,
		);
		expect(
			stats?.dateTimeCount.reduce(
				(total, bucket) => total + bucket.customerCount,
				0,
			),
		).toBe(1);
		expect(stats?.dateTimeCount.reduce((total, bucket) => total + bucket.childCount, 0)).toBe(expectedChildren);
	}, 15000);
});
