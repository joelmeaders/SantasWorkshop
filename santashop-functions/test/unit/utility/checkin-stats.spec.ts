import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { CheckIn, CheckInAggregatedStats } from '../../../src/models';
import { addCheckInToAggregatedStats } from '../../../src/utility/checkin-stats';

const createCheckIn = (overrides: Partial<CheckIn> = {}): CheckIn => ({
	checkInDateTime: new Date('2026-12-12T17:15:00.000Z'),
	inStats: true,
	registrationCode: 'ABCD2345',
	stats: {
		preregistered: true,
		children: 2,
		ageGroup02: 0,
		ageGroup35: 1,
		ageGroup68: 1,
		ageGroup911: 0,
		toyTypeInfant: 0,
		toyTypeBoy: 1,
		toyTypeGirl: 1,
		zipCode: '80204',
		modifiedAtCheckIn: false,
	},
	...overrides,
});

describe('addCheckInToAggregatedStats', () => {
	it('creates the local-time bucket for a first check-in', () => {
		const now = new Date('2026-12-12T17:16:00.000Z');

		expect(
			addCheckInToAggregatedStats(undefined, createCheckIn(), now),
		).toEqual({
			lastUpdated: now,
			dateTimeCount: [
				{
					dateKey: '2026-12-12',
					date: 12,
					hour: 10,
					customerCount: 1,
					childCount: 2,
					pregisteredCount: 1,
					modifiedCount: 0,
				},
			],
		});
	});

	it('conserves attendance counters and preserves previous aggregates for arbitrary check-ins', () => {
		const visit = fc.record({
			registrationCode: fc.constantFrom('ABCD2345', 'onsite'),
			stats: fc.record({
				children: fc.integer({ min: 1, max: 12 }),
				preregistered: fc.boolean(),
				modifiedAtCheckIn: fc.boolean(),
			}),
		});
		const now = new Date('2026-12-12T17:16:00.000Z');
		const legacyBucket = {
			date: 12,
			hour: 10,
			customerCount: 1,
			childCount: 2,
			pregisteredCount: 1,
			modifiedCount: 0,
		};

		fc.assert(
			fc.property(
				fc.boolean(),
				fc.array(visit, { minLength: 1, maxLength: 8 }),
				(legacy, visits) => {
					let current: CheckInAggregatedStats | undefined = legacy
						? {
								lastUpdated: now,
								dateTimeCount: [{ ...legacyBucket }],
							}
						: undefined;

					visits.forEach((visit, index) => {
						const previous = structuredClone(current);
						const result = addCheckInToAggregatedStats(
							current,
							createCheckIn({
								registrationCode: visit.registrationCode,
								stats: {
									...createCheckIn().stats!,
									...visit.stats,
								},
							}),
							now,
						);
						const completed = visits.slice(0, index + 1);
						expect(result).toEqual({
							lastUpdated: now,
							dateTimeCount: [
								{
									dateKey: '2026-12-12',
									date: 12,
									hour: 10,
									customerCount:
										completed.length + Number(legacy),
									childCount:
										completed.reduce(
											(sum, entry) =>
												sum + entry.stats.children,
											0,
										) + (legacy ? 2 : 0),
									pregisteredCount:
										completed.filter(
											(entry) =>
												entry.registrationCode !==
												'onsite',
										).length + Number(legacy),
									modifiedCount: completed.filter(
										(entry) =>
											entry.stats.modifiedAtCheckIn,
									).length,
								},
							],
						});
						expect(current).toEqual(previous);
						current = result;
					});
				},
			),
			{ seed: 20261210, numRuns: 100 },
		);
	});

	it('keeps a September check-in separate from a legacy December bucket', () => {
		const current: CheckInAggregatedStats = {
			lastUpdated: new Date('2026-12-05T17:00:00.000Z'),
			dateTimeCount: [
				{
					date: 5,
					hour: 10,
					customerCount: 2,
					childCount: 2,
					pregisteredCount: 2,
					modifiedCount: 0,
				},
			],
		};

		const result = addCheckInToAggregatedStats(
			current,
			createCheckIn({
				checkInDateTime: new Date('2026-09-05T16:15:00.000Z'),
			}),
		);

		expect(result.dateTimeCount).toHaveLength(2);
		expect(result.dateTimeCount[0]).not.toHaveProperty('dateKey');
		expect(result.dateTimeCount[1]).toMatchObject({
			dateKey: '2026-09-05',
			date: 5,
			hour: 10,
			customerCount: 1,
		});
	});

	it('rejects incomplete check-in data', () => {
		expect(() =>
			addCheckInToAggregatedStats(
				undefined,
				createCheckIn({ stats: undefined }),
			),
		).toThrow('Cannot aggregate an incomplete check-in record.');
	});
});
