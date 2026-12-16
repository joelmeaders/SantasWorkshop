import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
	createStatsPage,
	type StatsPageFixture,
} from '../../../../../test-helpers';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { RegistrationPage } from './registration.page';
import { SHOP_DAYS } from '@santashop/core/admin/firestore';
import {
	DateTimeSlot,
	RegistrationStats,
	RegistrationOperationalStats,
	ScheduleStats,
} from '@santashop/models';
import { of, Subject, throwError } from 'rxjs';
describe('RegistrationPage', () => {
	let component: RegistrationPage;

	let collection: StatsPageFixture<
		RegistrationPage,
		RegistrationStats
	>['collection'];
	beforeEach(() => {
		({ component, collection } = createStatsPage<
			RegistrationPage,
			RegistrationStats
		>(RegistrationPage, {
			provide: SHOP_DAYS,
			useValue: [10, 11, 12, 13],
		}));
	});

	const first = new Date('2026-12-10T18:00:00Z');
	const second = new Date('2026-12-11T18:00:00Z');
	const slot = (
		dateTime: Date,
		maxSlots: number,
		slotsReserved: number,
	): DateTimeSlot => ({
		dateTime,
		maxSlots,
		slotsReserved,
		programYear: 2026,
		enabled: true,
	});
	const reports = (
		registration?: Partial<RegistrationStats>,
		schedule?: ScheduleStats,
		slots: DateTimeSlot[] = [],
	): void => {
		const saved = registration && {
			dateTimeCount: [],
			zipCodeCount: [],
			...registration,
		};
		collection.read.mockImplementation(
			(id) =>
				of(id.startsWith('registration-') ? saved : schedule) as never,
		);
		collection.readMany.mockReturnValue(of(slots) as never);
	};

	it('labels each appointment count with its Denver time even outside the usual window', () => {
		reports({}, { dateTimeCounts: [
			{ dateTime: new Date('2026-12-11T06:00:00Z'), count: 4 },
			{ dateTime: new Date('2026-12-10T07:00:00Z'), count: 2 },
			{ dateTime: new Date('2026-12-10T19:30:00Z'), count: 7 },
		] });
		component.refresh();
		expect(component.familiesBySlotsChartData()[0]).toMatchObject({
			labels: ['12am', '12:30pm', '11pm'],
			datasets: [{ data: [2, 7, 4] }],
		});
	});

	it('keeps legacy totals while marking new calculations and timestamps unavailable', () => {
		reports({ completedRegistrations: 7 });
		collection.readMany.mockReturnValue(of([]) as never);
		component.year = 2024;
		component.refresh();
		expect(component.registrationCount()).toBe(7);
		expect(component.outcomeRows()).toEqual([]);
		expect(component.snapshotRows()).toEqual([]);
		expect(component.registrationExportContext()).toContainEqual([
			'Updated at (UTC)',
			undefined,
		]);
		expect(component.childrenPerCustomer()).toBe(0);
	});

	it('reads archived outcomes and daily totals from saved stats without customer or appointment-slot records', () => {
		const operational: RegistrationOperationalStats = {
			coverage: 'current-records',
			registrationRecords: 5,
			submittedRegistrations: 0,
			draftRegistrations: 5,
			cancelledRegistrations: 0,
			recordedCancellationEvents: 0,
			checkedInRegistrations: 0,
			pastAppointmentRegistrations: 0,
			attendedPastAppointments: 0,
			unconfirmedPastAppointments: 0,
			attendanceStatusUnavailable: 0,
			missingAppointmentRegistrations: 0,
			invalidSubmissionDates: 0,
			completionRate: 0,
		};
		const calculatedAt = new Date('2025-09-10T06:00:00Z');
		reports(
			{
				completedRegistrations: 3,
				calculatedAt,
				operational,
				dailySnapshots: [
					{ ...operational, dateKey: '2025-09-12', calculatedAt },
					{ ...operational, dateKey: '2025-09-10', calculatedAt },
				],
			},
			{ dateTimeCounts: [] },
		);
		collection.readMany.mockClear().mockImplementation(() => {
			throw new Error(
				'Historical customer and slot records have been deleted',
			);
		});
		component.year = 2025;
		component.refresh();
		expect(component.registrationCount()).toBe(3);
		expect(component.outcomeRows()).toContainEqual([
			{ label: 'Canceled', description: expect.any(String) },
			0,
		]);
		expect(component.outcomeRows()).toContainEqual([
			{ label: 'Completion rate', description: expect.any(String) },
			'0.0%',
		]);
		expect(component.outcomeRows()).toContainEqual([
			{ label: 'Attendance rate', description: expect.any(String) },
			undefined,
		]);
		expect(component.snapshotRows()[0]).toEqual([
			'2025-09-10',
			'2025-09-10T06:00:00.000Z',
			5,
			0,
			5,
			0,
			0,
			'0.0%',
		]);
		expect(component.appointmentExportContext()).toContainEqual([
			'Updated at (UTC)',
			undefined,
		]);

		expect(collection.readMany).not.toHaveBeenCalled();
		expect(component.capacityByDay()).toEqual([]);
	});

	it('conserves every ZIP total across chart groups, rows and exports', () => {
		const counts = fc.array(fc.integer({ min: 1, max: 100 }), {
			minLength: 5,
			maxLength: 12,
		});
		fc.assert(
			fc.property(counts, (values) => {
				const total = values.reduce((a, b) => a + b, 0);
				const zipCodeCount = values.map((count, i) => ({
					zip: 80200 + i,
					count,
					childCount: 2 * count,
				}));
				reports({ completedRegistrations: total, zipCodeCount });
				component.refresh();
				const chart = component.topTenZipCodesCountData();
				const top = [...values].sort((a, b) => b - a).slice(0, 4);
				const other = total - top.reduce((a, b) => a + b, 0);
				expect(chart.labels).toContainEqual([
					'Other',
					other + ' Shoppers',
				]);
				expect(chart.datasets[0].data).toEqual([...top, other]);
				expect(component.zipRows()).toHaveLength(values.length);
				expect(component.zipTotals()).toEqual([
					'Total',
					total,
					2 * total,
				]);
				expect(component.zipRows()).toEqual(
					expect.arrayContaining(
						zipCodeCount.map(({ zip, count, childCount }) => [
							String(zip),
							count,
							childCount,
						]),
					),
				);
			}),
			{ seed: 20261213, numRuns: 8, examples: [[[6, 5, 4, 3, 2, 1]]] },
		);
	});

	it('aggregates demographics across days and sorts appointments and ZIP codes', () => {
		const ages = (
			age02 = 0,
			age35 = 0,
			age68 = 0,
			age911 = 0,
		): RegistrationStats['dateTimeCount'][number]['stats']['girls'] => ({
			age02,
			age35,
			age68,
			age911,
			total: age02 + age35 + age68 + age911,
		});
		const dateTimeCounts = [
			{ dateTime: first, count: 1 },
			{ dateTime: second, count: 2 },
		];
		reports(
			{
				completedRegistrations: 3,
				dateTimeCount: [
					{
						...dateTimeCounts[1],
						childCount: 4,
						stats: {
							infants: ages(1),
							girls: ages(0, 1, 1),
							boys: ages(0, 0, 1),
						},
					},
					{
						...dateTimeCounts[0],
						childCount: 2,
						stats: {
							infants: ages(),
							girls: ages(0, 0, 0, 1),
							boys: ages(0, 1),
						},
					},
				],
				zipCodeCount: [
					{ zip: 80205, count: 3, childCount: 4 },
					{ zip: 80219, count: 8, childCount: 9 },
					{ zip: 80204, count: 5, childCount: 5 },
				],
			},
			{ dateTimeCounts },
			[slot(first, 10, 12), slot(second, 20, 5)],
		);
		component.refresh();
		expect(component.registrationCount()).toBe(3);
		expect(component.registrationCountBySchedule()).toBe(3);
		expect(component.childCount()).toBe(6);
		expect(component.childrenPerCustomer()).toBe(2);
		expect(component.girlBoyInfantCounts()).toEqual([3, 2, 1]);
		expect(component.statsNull()).toBe(false);
		const families = component.familiesBySlotsChartData();
		expect(families).toHaveLength(4);
		expect(families.slice(0, 2)).toMatchObject([
			{ datasets: [{ label: '10th', data: [1] }] },
			{ datasets: [{ label: '11th', data: [2] }] },
		]);
		expect(component.topTenZipCodesCountData()).toMatchObject({
			labels: [
				['80219', '8 Shoppers'],
				['80204', '5 Shoppers'],
				['80205', '3 Shoppers'],
			],
			datasets: [{ data: [8, 5, 3] }],
		});
	});

	it('separates overbooking from remaining capacity without losing reservations', () => {
		const count = fc.integer({ min: 1, max: 100 });
		fc.assert(
			fc.property(
				count,
				count,
				count,
				count,
				(total, extra, used, free) => {
					reports(undefined, undefined, [
						slot(first, total, total + extra),
						slot(second, used + free, used),
					]);
					component.refresh();
					expect(component.hasScheduleData()).toBe(true);

					const days = component.capacityByDay();
					expect(days).toHaveLength(4);
					expect(days[0]).toMatchObject({
						label: '10th',
						used: total + extra,
						total,
						remaining: 0,
						overflow: extra,
						chartData: {
							labels: ['Used', 'Overflow'],
							datasets: [{ data: [total, extra] }],
						},
					});
					expect(days[1]).toMatchObject({
						label: '11th',
						used,
						total: used + free,
						remaining: free,
						overflow: 0,
						chartData: {
							labels: ['Used', 'Remaining'],
							datasets: [{ data: [used, free] }],
						},
					});
				},
			),
			{ seed: 20261213, numRuns: 8, examples: [[10, 2, 5, 15]] },
		);
		expect(component.getTotalCount([2, [3, 7], null, 4])).toBe(9);
	});
	it('refreshes saved report inputs, retries errors, and skips live records for past years', () => {
		collection.read.mockReturnValue(throwError(() => new Error('offline')));
		component.refresh();
		expect(component.state().status).toBe('error');
		collection.read.mockClear().mockReturnValue(of(undefined));
		collection.readMany.mockClear().mockReturnValue(of([]) as never);
		component.year = 2025;
		component.ionViewWillEnter();
		expect(collection.read).toHaveBeenCalledTimes(2);
		expect(collection.read).toHaveBeenCalledWith('registration-2025');
		expect(collection.read).toHaveBeenCalledWith('schedule-2025');
		expect(collection.readMany).not.toHaveBeenCalled();
		expect(component.state().status).toBe('ready');
		expect(component.hasScheduleData()).toBe(false);
		expect(component.statsNull()).toBe(true);
		expect(component.registrationCountBySchedule()).toBe(0);
		expect(component.appointmentRows()).toEqual([]);
		expect(component.childrenPerCustomer()).toBe(0);
		expect(component.capacityByDay()).toEqual([]);
	});
	it('reports saved appointments with or without live capacity and falls back to nightly totals', () => {
		const dateTime = first;
		fc.assert(
			fc.property(
				fc.integer({ min: 1, max: 100 }),
				fc.boolean(),
				fc.boolean(),
				(count, schedule, live) => {
					const row = { dateTime, count };
					const stats = {
						completedRegistrations: count,
						dateTimeCount: [
							{
								...row,
								childCount: count,
							} as RegistrationStats['dateTimeCount'][number],
						],
					};
					reports(
						schedule ? undefined : stats,
						schedule ? { dateTimeCounts: [row] } : undefined,
						live ? [slot(first, 20, 0)] : [],
					);
					component.refresh();
					expect(component.registrationCountBySchedule()).toBe(count);
					expect(component.familiesBySlots()).toEqual([
						{ date: dateTime, count },
					]);
					expect(component.hasScheduleData()).toBe(schedule || live);
					expect(component.appointmentExportContext()).toContainEqual(
						[
							'Source',
							schedule
								? 'Saved appointment totals'
								: 'Nightly registration report',
						],
					);
					expect(component.capacityByDay().length > 0).toBe(live);
					expect(component.appointmentRows()).toEqual([
						['Dec 10, 2026, 11:00 AM', count],
					]);
					expect(component.appointmentDisplayRows()).toEqual(
						component.appointmentRows(),
					);
					expect(component.appointmentTotals()).toEqual([
						'Total',
						count,
					]);
				},
			),
			{
				seed: 20261213,
				numRuns: 10,
				examples: [
					[4, false, true],
					[7, true, false],
					[23, true, true],
					[1, false, false],
				],
			},
		);
	});
	it('retains large appointment counts in both chart and totals', () => {
		reports(undefined, { dateTimeCounts: [{ dateTime: first, count: 601 }] }, []);
		component.refresh();
		expect(component.appointmentTotals()).toEqual(['Total', 601]);
		expect(component.familiesBySlotsChartData()[0].datasets[0].data).toEqual([601]);
	});

	it('supplies ZIP and capacity data when the first report arrives synchronously', () => {
		reports(
			{
				completedRegistrations: 1,
				zipCodeCount: [{ zip: 80219, count: 1, childCount: 1 }],
			},
			undefined,
			[slot(first, 20, 5)],
		);
		component = TestBed.runInInjectionContext(() => new RegistrationPage());
		expect(component.topTenZipCodesCountData().datasets[0].data).toEqual([1]);
		expect(component.capacityByDay()[0].chartData.datasets[0].data).toEqual([5, 15]);
	});

	it('cancels an old report on refresh and releases pending reads on destruction', () => {
		const oldReport = new Subject<RegistrationStats | undefined>();
		collection.read
			.mockReturnValue(of(undefined))
			.mockReturnValueOnce(oldReport.asObservable());
		collection.readMany.mockReturnValue(of([]) as never);
		component.refresh();
		expect(component.state().status).toBe('loading');
		expect(oldReport.observed).toBe(true);
		component.refresh();
		expect(oldReport.observed).toBe(false);
		oldReport.next({
			completedRegistrations: 99,
			dateTimeCount: [],
			zipCodeCount: [],
		});
		oldReport.complete();
		expect(component.registrationCount()).toBe(0);
		const pendingReport = new Subject<RegistrationStats | undefined>();
		collection.read.mockReturnValueOnce(pendingReport.asObservable());
		component.refresh();
		expect(pendingReport.observed).toBe(true);
		TestBed.resetTestingModule();
		expect(pendingReport.observed).toBe(false);
	});
});

it('localizes program days without changing booking totals or downloaded times', async () => {
	const days = [1, 2, 3, 11, 12, 13, 21, 22, 23];
	const { component, collection } = createStatsPage<RegistrationPage, RegistrationStats>(
		RegistrationPage, { provide: SHOP_DAYS, useValue: days },
	);
	const slots = days.map((day) => ({ dateTime: new Date(Date.UTC(2026, 11, day, 18)), count: day }));
	collection.read.mockImplementation((id) => of(id.startsWith('schedule-') ? { dateTimeCounts: slots } : undefined) as never);
	collection.readMany.mockReturnValue(of([]) as never);
	component.refresh();
	const labels = (): string[] => component.familiesBySlotsChartData().map((chart) => chart.datasets[0].label);
	expect(labels()).toEqual(['1st', '2nd', '3rd', '11th', '12th', '13th', '21st', '22nd', '23rd']);
	const rows = structuredClone(component.appointmentRows());
	const totals = component.appointmentTotals();
	await TestBed.inject(AdminLanguageService).setLanguage('es');
	expect(labels()).toEqual(days.map((day) => 'Día ' + day));
	expect(component.appointmentRows()).toEqual(rows);
	expect(component.appointmentTotals()).toEqual(totals);
});
