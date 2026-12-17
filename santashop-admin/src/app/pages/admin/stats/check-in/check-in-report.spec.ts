import { deferred } from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createReport, provideCallables, settle, type ReportCollection } from '../../../../../test-helpers';
import { CheckInReport } from './check-in-report';
import { CheckInAggregatedStats } from '@santashop/models';
import { of, Subject, throwError } from 'rxjs';
describe('CheckInReport', () => {
	let report: CheckInReport;
	const timing = vi.fn();
	let collection: ReportCollection<CheckInAggregatedStats>;
	beforeEach(() => {
		timing.mockReset().mockResolvedValue({ data: null });
		({ report, collection } = createReport<CheckInReport, CheckInAggregatedStats>(
			CheckInReport, provideCallables({ checkInTiming: timing }),
		));
	});

	it('distinguishes a pending read from a completed, empty report', async () => {
		const pending = new Subject<CheckInAggregatedStats | undefined>();
		collection.read.mockReturnValue(pending);

		report.refresh();
		TestBed.tick();
		expect(report.checkInState().status).toBe('loading');
		pending.next(undefined);
		await settle();
		expect(report.checkInState().status).toBe('empty');
		expect(report.attendanceRows()).toEqual([]);
	});

	it('retries failed statistics on re-entry', async () => {
		collection.read.mockReturnValue(throwError(() => new Error('offline')));

		report.refresh();
		await settle();
		expect(report.checkInState().status).toBe('error');
		collection.read.mockReturnValue(of(undefined));
		report.refresh();
		await settle();
		expect(report.checkInState().status).toBe('empty');
	});

	it('does not display an impossible check-in date as attendance on another day', async () => {
		collection.read.mockReturnValue(of({
			lastUpdated: new Date('2026-03-05T13:00:00Z'),
			dateTimeCount: [{
				dateKey: '2026-02-30', date: 30, hour: 11,
				customerCount: 2, childCount: 3, pregisteredCount: 1, modifiedCount: 1,
			}],
		} as CheckInAggregatedStats));
		report.refresh();
		await settle();
		expect(report.checkInsByDayHour()[0].datasets[0].label).toBe('Unavailable');
		expect(report.totalCustomers()).toBe(2);
		expect(report.attendanceRows()[0][0]).toBe('2026-02-30');
	});

	it('keeps local September and legacy December attendance separate in charts, rows and totals', async () => {
		const lastUpdated = new Date('2026-12-10T18:00:00Z');
		const count = fc.integer({ min: 1, max: 99 });
		const check = fc.asyncProperty(count, count, fc.boolean(), async (a, b, local) => {
			const early = local ? '2026-09-05' : '2026-12-10';
			const late = local ? '2026-12-05' : '2026-12-11';
			// Newer reports count walk-ins among changes. Legacy reports can omit them.
			const firstChanges = local ? a - 1 : 0;
			const lastChanges = local ? b : 1;
			const dateTimeCount = [
				{
					date: local ? 5 : 11,
					hour: 13,
					customerCount: b,
					childCount: b + 2,
					pregisteredCount: b - 1,
					modifiedCount: lastChanges,
				},
				{
					...(local ? { dateKey: early } : {}),
					date: local ? 5 : 10,
					hour: 9,
					customerCount: a,
					childCount: a - 1,
					pregisteredCount: 1,
					modifiedCount: firstChanges,
				},
			];
			collection.read.mockReturnValue(
				of({
					lastUpdated,
					dateTimeCount,
				} as CheckInAggregatedStats),
			);
			report.refresh();
			await settle();
			expect(report.checkinLastUpdated()).toEqual(lastUpdated);
			const total = a + b;
			const totals = [total, total + 1, b, a];
			expect([
				report.totalCustomers(),
				report.totalChildren(),
				report.totalPreregistered(),
				report.onSiteRegistrations(),
			]).toEqual(totals);
			expect(report.totalModifiedRegistrations()).toBeCloseTo(
				local ? b - 1 : a - 1,
			);
			expect(report.attendanceRows()).toEqual([
				[early, '09:00', a, a - 1, 1, a - 1, firstChanges],
				[late, '13:00', b, b + 2, b - 1, 1, lastChanges],
			]);
			expect(report.attendanceTotals()).toEqual([
				'Total',
				'',
				...totals,
				firstChanges + lastChanges,
			]);
			expect(report.exportContext()).toContainEqual([
				'Date notes',
				'Older reports use December when no month was saved',
			]);
			const day = (label: string, n: number, hour: string) => ({
				labels: [hour], datasets: [{ label, data: [n] }],
			});
			expect(report.checkInsByDayHour()).toMatchObject([
				day(local ? 'Sep 5, 2026' : 'Dec 10, 2026', a, '9am'),
				day(local ? 'Dec 5, 2026' : 'Dec 11, 2026', b, '1pm'),
			]);
		});
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 8,
			examples: [
				[2, 3, false],
				[2, 1, true],
			],
		});
	});

	it('switches chart views and safely totals mixed chart values', () => {
		expect(report.viewButtonText()).toBe('Show children');
		report.switchView();
		expect(report.viewButtonText()).toBe('Show shoppers');
		expect(report.addValues()).toBe(0);
		expect(report.addValues([2, [3, 9], null, 4])).toBe(9);
	});
	it('discards pending timing when leaving the current season and reloads on return', async () => {
		const pending = deferred<{ data: { paired: number } }>();
		timing.mockReturnValueOnce(pending.promise);
		TestBed.tick();
		report.year.set(2025);
		TestBed.tick();
		pending.resolve({ data: { paired: 12 } });
		await settle();
		expect(report.arrivalTimes()).toBeUndefined();
		expect(timing).toHaveBeenCalledExactlyOnceWith({ year: 2026 });
		report.year.set(2026);
		await settle();
		expect(timing).toHaveBeenCalledTimes(2);
		expect(report.arrivalTimes()).toBeNull();
	});

	it('coalesces timing retries and retains the sign of each daily average', async () => {
		timing.mockRejectedValueOnce(new Error('offline'));
		await settle();
		expect(report.timing.error()).toBeDefined();
		await fc.assert(
			fc.asyncProperty(fc.integer({ min: 1, max: 180 }), async (minutes) => {
				const totals = { paired: 5, early: 2, onTime: 1, late: 2 };
				const days = [-minutes, 0, minutes].map((meanMinutes, index) => ({
					...totals,
					date: '2026-12-1' + index,
					meanMinutes,
				}));
				timing.mockClear().mockResolvedValue({ data: { days } });
				report.refresh();
				report.refresh();
				await settle();
				expect(timing).toHaveBeenCalledOnce();
				expect(report.arrivalTimes()?.days).toEqual(days);
				expect(report.dayRows()).toEqual([
					['2026-12-10', 5, 2, 1, 2, '-' + minutes],
					['2026-12-11', 5, 2, 1, 2, '0'],
					['2026-12-12', 5, 2, 1, 2, '+' + minutes],
				]);
			}),
			{ seed: 20261213, numRuns: 12 },
		);
		timing.mockResolvedValue({ data: null });
		report.refresh();
		await settle();
		expect(report.arrivalTimes()).toBeNull();
		expect(report.dayRows()).toEqual([]);
	});
});
