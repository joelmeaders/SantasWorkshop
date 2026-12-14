import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
import {
	loadTriggerScheduledHandlers,
	type TriggerScheduledAdminMock,
} from '../helpers/trigger-scheduled.unit-helper';

describe('scheduled reports', () => {
	let db: TriggerScheduledAdminMock;

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2025-12-12T06:59:00Z'));
		db = createBackgroundAdminMock();
		for (const name of [
			'registrations',
			'checkins',
			'cancellations',
			'users',
		])
			db.setCollectionDocs(name, []);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	});

	it.each([
		['2025-07-14T12:00:00Z', undefined],
		['2025-11-14T06:59:00Z', undefined], // Nov 13 in Denver
		['2025-11-14T07:00:00Z', '2025-11-14'],
		['2025-12-21T06:59:00Z', '2025-12-20'],
		['2025-12-21T07:00:00Z', undefined],
		['2026-11-14T06:59:00Z', undefined], // Denver boundary recurs annually
		['2026-11-14T07:00:00Z', '2026-11-14'],
	])('applies the Denver snapshot season at %s', async (instant, dateKey) => {
		const programYear = instant.slice(0, 4);
		vi.stubEnv('SANTASHOP_PROGRAM_YEAR', programYear);
		vi.stubEnv(
			'SANTASHOP_EVENT_DISPLAY_NAME',
			programYear + ' Denver Santa Claus Shop',
		);
		const { scheduledRegistrationStats } =
			await loadTriggerScheduledHandlers(db);
		const path = 'stats/registration-' + programYear;
		const historical = {
			dateKey: programYear + '-11-01',
			registrationRecords: 999,
		};
		db.setDocSnapshot(path, { dailySnapshots: [historical] });
		vi.setSystemTime(new Date(instant));
		await scheduledRegistrationStats();
		expect(db.getDocRef(path).set).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				completedRegistrations: 0,
				dailySnapshots: dateKey
					? [historical, expect.objectContaining({ dateKey })]
					: [historical],
			}),
			{ merge: false },
		);
	});

	function expectReport(name: string, fields: Record<string, unknown>): void {
		expect(
			db.getDocRef('stats/' + name + '-2025').set,
		).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(fields), {
			merge: false,
		});
	}
	const submitted = {
		programYear: 2025,
		registrationSubmittedOn: new Date('2025-11-01T12:00:00Z'),
	};
	const timestamp = (date: Date): { toDate: () => Date } => ({
		toDate: () => date,
	});

	it('uses the time after the read for registration, attendance, cancellations and signups', async () => {
		const { scheduledRegistrationStats, scheduledUserStats } =
			await loadTriggerScheduledHandlers(db);
		const before = new Date('2025-12-11T12:00:00Z');
		const during = new Date(before.getTime() + 1000);
		const calculatedAt = new Date(before.getTime() + 2000);
		const dateKey = '2025-12-11';
		const duringRead = (name: string, docs: unknown[]): void => {
			vi.setSystemTime(before);
			db.getCollectionRef(name).get.mockImplementationOnce(async () => {
				await Promise.resolve();
				vi.setSystemTime(calculatedAt);
				return { docs };
			});
		};
		const slot = (day: number): { dateTime: Date } => ({
			dateTime: new Date(Date.UTC(2025, 11, day, 19)),
		});
		duringRead('registrations', [
			{
				id: 'new',
				data: () => ({
					...submitted,
					registrationSubmittedOn: during,
					dateTimeSlot: slot(12),
				}),
			},
			{
				id: 'attended',
				data: () => ({ ...submitted, dateTimeSlot: slot(10) }),
			},
		]);
		db.setCollectionDocs('checkins', [
			{
				id: 'attended',
				data: {
					registrationCode: 'preregistered',
					checkInDateTime: during,
				},
			},
		]);
		db.setCollectionDocs('cancellations', [
			{
				id: 'cancelled',
				data: { programYear: 2025, cancelledOn: during },
			},
		]);
		await scheduledRegistrationStats();
		const counts = {
			submittedRegistrations: 2,
			invalidSubmissionDates: 0,
			completionRate: 1,
			checkedInRegistrations: 1,
			recordedCancellationEvents: 1,
		};
		expectReport('registration', {
			calculatedAt,
			operational: expect.objectContaining(counts),
			dailySnapshots: [
				expect.objectContaining({ ...counts, dateKey, calculatedAt }),
			],
		});
		duringRead('users', [
			{ id: 'new', data: () => ({}), createTime: timestamp(during) },
		]);
		await scheduledUserStats();
		expectReport('user', {
			calculatedAt,
			totalUsers: 1,
			signupDatesUnavailable: 0,
			dailySignups: [{ dateKey, count: 1 }],
		});
	});

	it('conserves family and child counts across ZIP and appointment formats while skipping missing buckets', async () => {
		const { scheduledRegistrationStats } =
			await loadTriggerScheduledHandlers(db);
		const date = new Date('2025-12-10T18:00:00Z');
		const size = fc.integer({ min: 1, max: 6 });
		await fc.assert(
			fc.asyncProperty(
				fc.array(size, { minLength: 2, maxLength: 8 }),
				async (sizes) => {
					vi.clearAllMocks();
					const families = sizes.map((n, i) => ({
						id: String(i),
						data: {
							...submitted,
							uid: String(i),
							zipCode: i ? '80205' : '80205-1111',
							children: Array.from({ length: n }, (_, j) =>
								j
									? { toyType: 'girls' }
									: i
										? { toyType: 'boys', ageGroup: '6-8' }
										: { toyType: 'girls', ageGroup: '3-5' },
							),
							dateTimeSlot: {
								dateTime: i ? date : timestamp(date),
							},
						},
					}));
					db.setCollectionDocs('registrations', [
						...families,
						{
							id: 'missing',
							data: {
								...submitted,
								uid: 'missing',
								children: [],
							},
						},
					]);
					await scheduledRegistrationStats();
					const totals = {
						count: sizes.length,
						childCount: sizes.reduce((a, b) => a + b, 0),
					};
					expectReport('registration', {
						completedRegistrations: sizes.length + 1,
						dateTimeCount: [
							expect.objectContaining({
								...totals,
								dateTime: date,
							}),
						],
						zipCodeCount: [
							expect.objectContaining({ ...totals, zip: 80205 }),
						],
					});
				},
			),
			{ seed: 20261213, numRuns: 12, examples: [[[1, 2]]] },
		);
	});

	it('keeps historical snapshots when refreshing a legacy report with no current records', async () => {
		const { scheduledRegistrationStats } =
			await loadTriggerScheduledHandlers(db);
		const historical = {
			dateKey: '2025-12-10',
			submittedRegistrations: 5,
			calculatedAt: new Date('2025-12-10T23:00:00Z'),
		};
		db.setDocSnapshot('stats/registration-2025', {
			completedRegistrations: 5,
			dateTimeCount: [],
			zipCodeCount: [],
			dailySnapshots: [historical],
		});
		await scheduledRegistrationStats();
		expectReport('registration', {
			schemaVersion: 2,
			calculatedAt: expect.any(Date),
			programYear: 2025,
			completedRegistrations: 0,
			dailySnapshots: expect.arrayContaining([historical]),
			operational: expect.objectContaining({ registrationRecords: 0 }),
		});
	});

	it('counts unknown ZIPs and referrals independently across all profiles', async () => {
		const { scheduledUserStats } = await loadTriggerScheduledHandlers(db);
		const count = fc.integer({ min: 1, max: 6 });
		await fc.assert(
			fc.asyncProperty(
				count,
				count,
				count,
				async (complete, noZip, noReferrer) => {
					vi.clearAllMocks();
					const school = { referredBy: 'School' };
					const users = [
						...Array(complete).fill({
							...school,
							zipCode: '80205-1111',
						}),
						...Array(noReferrer).fill({ zipCode: '80205' }),
						...Array(noZip).fill(school),
						{ zipCode: ' ', referredBy: ' ' },
					];
					db.setCollectionDocs(
						'users',
						users.map((data, i) => ({ id: String(i), data })),
					);
					await scheduledUserStats();
					expectReport('user', {
						totalUsers: users.length,
						population: 'all-users',
						schemaVersion: 2,
						programYear: 2025,
						calculatedAt: expect.any(Date),
						signupDatesUnavailable: users.length,
						zipCodeCount: [
							{ zip: '80205', count: complete + noReferrer },
							{ zip: 'Unknown', count: noZip + 1 },
						],
						referrerCount: [
							{ referrer: 'School', count: complete + noZip },
							{ referrer: 'Unknown', count: noReferrer + 1 },
						],
					});
				},
			),
			{ seed: 20261213, numRuns: 12, examples: [[1, 1, 1]] },
		);
	});

	it('groups profile dates in Denver and preserves earlier counts across deletions', async () => {
		const { scheduledUserStats } = await loadTriggerScheduledHandlers(db);
		const dates = [
			'2025-11-02T01:00Z',
			'2025-11-02T02:00Z',
			'2024-11-01T12:00Z',
			undefined,
		];
		db.getCollectionRef('users').get.mockResolvedValue({
			docs: dates.map((date, i) => ({
				id: String(i),
				data: () => ({}),
				createTime: date && timestamp(new Date(date)),
			})),
		});
		const prior = { dateKey: '2025-10-31', count: 7 };
		db.setDocSnapshot('stats/user-2025', { dailySignups: [prior] });
		await scheduledUserStats();
		expectReport('user', {
			dailySignups: [prior, { dateKey: '2025-11-01', count: 2 }],
			signupDatesOutsideProgramYear: 1,
			signupDatesUnavailable: 1,
		});
	});

	it('marks only uncounted check-ins and rolls them into one local hour', async () => {
		const { scheduledCheckInStats } =
			await loadTriggerScheduledHandlers(db);
		await expect(scheduledCheckInStats()).resolves.toBe('No checkins');
		expect(db.transactionSet).not.toHaveBeenCalled();
		const sizes = fc.array(fc.integer({ min: 1, max: 6 }), {
			minLength: 2,
			maxLength: 10,
		});
		await fc.assert(
			fc.asyncProperty(sizes, async (families) => {
				vi.clearAllMocks();
				const rows = families.map((children, i) => ({
					id: String(i),
					data: {
						registrationCode: i ? 'onsite' : 'ABCD1234',
						inStats: false,
						checkInDateTime: timestamp(
							new Date(Date.UTC(2025, 11, 10, 18, i * 5)),
						),
						stats: { children, modifiedAtCheckIn: i === 0 },
					},
				}));
				db.setCollectionDocs('checkins', rows);
				db.setDocSnapshot('stats/checkin-2025', {
					lastUpdated: new Date('2025-12-01'),
					dateTimeCount: [],
				});
				await expect(scheduledCheckInStats()).resolves.toBe(
					'Reset Checkins',
				);
				expect(db.transactionSet).toHaveBeenCalledTimes(
					rows.length + 1,
				);
				for (const { id } of rows)
					expect(
						db.getDocRef('checkins/' + id).set,
					).toHaveBeenCalledWith({ inStats: true }, { merge: true });
				expectReport('checkin', {
					dateTimeCount: [
						expect.objectContaining({
							dateKey: '2025-12-10',
							customerCount: rows.length,
							childCount: families.reduce((a, b) => a + b, 0),
							pregisteredCount: 1,
							modifiedCount: 1,
						}),
					],
				});
			}),
			{ seed: 20261213, numRuns: 10, examples: [[[2, 1]]] },
		);
	});
});
