import { createComponentWithoutTemplate } from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { CheckInTimingComponent } from './check-in-timing.component';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createStatsPage,
	provideCallables,
	type StatsPageFixture,
} from '../../../../../test-helpers';
import { CheckInPage } from './check-in.page';
import { CheckInAggregatedStats } from '@santashop/models';
import { of, Subject, throwError } from 'rxjs';
describe('CheckInPage', () => {
	let component: CheckInPage;

	let collection: StatsPageFixture<
		CheckInPage,
		CheckInAggregatedStats
	>['collection'];
	beforeEach(() => {
		({ component, collection } = createStatsPage<
			CheckInPage,
			CheckInAggregatedStats
		>(CheckInPage));
	});

	it('distinguishes a pending read from a completed, empty report', () => {
		const pending = new Subject<CheckInAggregatedStats | undefined>();
		collection.read.mockReturnValue(pending);

		component.refresh();
		expect(component.checkInState().status).toBe('loading');
		pending.next(undefined);
		expect(component.checkInState().status).toBe('empty');
		expect(component.hasData()).toBe(false);
		expect(component.attendanceRows()).toEqual([]);
	});

	it('retries failed statistics on re-entry', () => {
		collection.read.mockReturnValue(throwError(() => new Error('offline')));

		component.refresh();
		expect(component.checkInState().status).toBe('error');
		collection.read.mockReturnValue(of(undefined));
		component.ionViewWillEnter();
		expect(component.checkInState().status).toBe('empty');
	});

	it('does not display an impossible check-in date as attendance on another day', () => {
		collection.read.mockReturnValue(of({
			lastUpdated: new Date('2026-03-05T13:00:00Z'),
			dateTimeCount: [{
				dateKey: '2026-02-30', date: 30, hour: 11,
				customerCount: 2, childCount: 3, pregisteredCount: 1, modifiedCount: 1,
			}],
		} as CheckInAggregatedStats));
		component.refresh();
		expect(component.checkInsByDayHour()[0].datasets[0].label).toBe('Unavailable');
		expect(component.totalCustomers()).toBe(2);
		expect(component.attendanceRows()[0][0]).toBe('2026-02-30');
	});

	it('keeps local September and legacy December attendance separate in charts, rows and totals', () => {
		const lastUpdated = new Date('2026-12-10T18:00:00Z');
		const count = fc.integer({ min: 1, max: 99 });
		const check = fc.property(count, count, fc.boolean(), (a, b, local) => {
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
			component.refresh();
			expect(component.hasData()).toBe(true);
			expect(component.checkinLastUpdated()).toEqual(lastUpdated);
			const total = a + b;
			const totals = [total, total + 1, b, a];
			expect([
				component.totalCustomers(),
				component.totalChildren(),
				component.totalPreregistered(),
				component.onSiteRegistrations(),
			]).toEqual(totals);
			expect(component.totalModifiedRegistrations()).toBeCloseTo(
				local ? b - 1 : a - 1,
			);
			expect(component.attendanceRows()).toEqual([
				[early, '09:00', a, a - 1, 1, a - 1, firstChanges],
				[late, '13:00', b, b + 2, b - 1, 1, lastChanges],
			]);
			expect(component.attendanceTotals()).toEqual([
				'Total',
				'',
				...totals,
				firstChanges + lastChanges,
			]);
			expect(component.exportContext()).toContainEqual([
				'Date notes',
				'Older reports use December when no month was saved',
			]);
			const day = (label: string, n: number, hour: string) => ({
				datasets: [{ label, data: [n], dataSeriesLabels: [hour] }],
			});
			expect(component.checkInsByDayHour()).toMatchObject([
				day(local ? 'Sep 5, 2026' : 'Dec 10, 2026', a, '9am'),
				day(local ? 'Dec 5, 2026' : 'Dec 11, 2026', b, '1pm'),
			]);
		});
		fc.assert(check, {
			seed: 20261213,
			numRuns: 8,
			examples: [
				[2, 3, false],
				[2, 1, true],
			],
		});
	});

	it('switches chart views and safely totals mixed chart values', () => {
		expect(component.viewButtonText()).toBe('Show children');
		component.switchView();
		expect(component.viewButtonText()).toBe('Show shoppers');
		expect(component.addValues()).toBe(0);
		expect(component.addValues([2, [3, 9], null, 4])).toBe(9);
	});
});

it('waits for the selected year, coalesces timing reads and retains the sign of each daily average', async () => {
	const timing = vi.fn().mockRejectedValueOnce(new Error('offline'));
	TestBed.configureTestingModule({
		providers: [provideCallables({ checkInTiming: timing })],
	});
	const fixture = createComponentWithoutTemplate(CheckInTimingComponent);
	const report = fixture.instance;
	fixture.setInput('year', null);
	TestBed.tick();
	expect(report.state()).toBe('idle');
	expect(timing).not.toHaveBeenCalled();
	fixture.setInput('year', 2026);
	TestBed.tick();
	await expect.poll(() => report.state()).toBe('error');
	expect(timing).toHaveBeenCalledExactlyOnceWith({ year: 2026 });
	await fc.assert(
		fc.asyncProperty(fc.integer({ min: 1, max: 180 }), async (minutes) => {
			const totals = { paired: 5, early: 2, onTime: 1, late: 2 };
			const days = [-minutes, 0, minutes].map((meanMinutes, index) => ({
				...totals,
				date: '2026-12-1' + index,
				meanMinutes,
			}));
			timing.mockClear().mockResolvedValue({ data: { days } });
			await Promise.all([report.load(), report.load()]);
			expect(timing).toHaveBeenCalledOnce();
			expect(report.state()).toBe('ready');
			expect(report.dayRows()).toEqual([
				['2026-12-10', 5, 2, 1, 2, '-' + minutes],
				['2026-12-11', 5, 2, 1, 2, '0'],
				['2026-12-12', 5, 2, 1, 2, '+' + minutes],
			]);
		}),
		{ seed: 20261213, numRuns: 12 },
	);
	timing.mockResolvedValue({ data: null });
	await report.load();
	expect(report.state()).toBe('empty');
	expect(report.dayRows()).toEqual([]);
});
