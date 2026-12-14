import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';

import {
	createStatsPage,
	type StatsPageFixture,
	requireDefined,
} from '../../../../../test-helpers';
import { UserPage } from './user.page';
import { UserStats } from '@santashop/models';
import { of, throwError } from 'rxjs';
describe('UserPage', () => {
	let component: UserPage;

	let collection: StatsPageFixture<UserPage, UserStats>['collection'];
	beforeEach(() => {
		({ component, collection } = createStatsPage<UserPage, UserStats>(
			UserPage,
		));
	});

	it('labels the legacy population and clears all tables when the next year has no report', () => {
		collection.read.mockReturnValue(
			of({
				totalUsers: 2,
				referrerCount: [{ referrer: '', count: 2 }],
				zipCodeCount: [{ zip: '', count: 2 }],
			}),
		);
		component.refresh();
		expect(component.exportContext()).toContainEqual([
			'Includes',
			expect.stringContaining('Older totals may leave out shoppers'),
		]);
		expect(component.exportContext()).toContainEqual([
			'Updated at (UTC)',
			undefined,
		]);
		expect(component.referralRows()).toEqual([['Unknown', 2]]);
		expect(component.zipRows()).toEqual([['Unknown', 2]]);
		collection.read.mockReturnValue(of(undefined));
		component.year = 2025;
		component.refresh();
		expect(component.referralRows()).toEqual([]);
		expect(component.zipRows()).toEqual([]);
		expect(component.userRecord()).toBeUndefined();
		for (const result of [
			component.referrers,
			component.zipCodes,
			component.signupRows,
		])
			expect(result()).toEqual([]);
		for (const total of [component.zipTotal, component.referralTotal])
			expect(total()).toEqual(['Total', 0]);
	});

	it('charts the ten largest counts and retains every referral and ZIP in exports', () => {
		const counts = fc.array(fc.integer({ min: 1, max: 20 }), {
			minLength: 1,
			maxLength: 16,
		});
		const check = fc.property(counts, (values) => {
			const rows = values.map((count, i) => ({
				count,
				referrer: i ? 'School ' + i : 'Unknown',
				zip: String(80200 + i),
			}));
			const totalUsers = values.reduce((a, b) => a + b, 0);
			const data: UserStats = {
				population: 'all-users',
				totalUsers,
				referrerCount: rows,
				zipCodeCount: rows,
				dailySignups: [
					{ dateKey: '2026-09-09', count: totalUsers + 9 },
				],
				signupDatesUnavailable: 0,
				signupDatesOutsideProgramYear: 0,
			};
			collection.read.mockReturnValue(of(data));
			component.refresh();
			expect(component.exportContext()).toContainEqual([
				'Includes',
				'All saved shopper profiles',
			]);
			const ranked = [...rows].sort((a, b) => b.count - a.count);
			for (const [key, chart, table, total] of [
				[
					'referrer',
					component.referrers(),
					component.referralRows(),
					component.referralTotal(),
				],
				[
					'zip',
					component.zipCodes(),
					component.zipRows(),
					component.zipTotal(),
				],
			] as const) {
				expect(chart).toMatchObject(
					ranked
						.slice(0, 10)
						.map((row) => ({ label: row[key], data: [row.count] })),
				);
				expect(table).toEqual(
					ranked.map((row) => [row[key], row.count]),
				);
				expect(total).toEqual(['Total', totalUsers]);
			}
			expect(component.signupRows()).toEqual([
				['2026-09-09', totalUsers + 9],
			]);
			expect(component.signupExportContext()).toContainEqual([
				'Includes',
				'Highest saved shopper count for each profile creation day, including profiles later removed',
			]);
			expect(component.signupExportContext()).toContainEqual([
				'Shopper profiles with missing creation dates',
				0,
			]);
			expect(component.signupExportContext()).toContainEqual([
				'Shopper profiles created in other years',
				0,
			]);
			expect(component.signupExportContext().flat()).not.toContain(
				'All saved shopper profiles',
			);
			expect(component.signupExportContext()).toContainEqual([
				'Counting notes',
				expect.stringContaining('may exceed the current shopper total'),
			]);
		});
		fc.assert(check, {
			seed: 20261213,
			numRuns: 8,
			examples: [[[3, 8, 5]], [Array(11).fill(1)]],
		});
	});

	it('formats labels through both chart data-label formatters', () => {
		for (const [config, label] of [
			[component.barChartOptions, ''],
			[component.zipCodeChartOptions, ' Shoppers'],
		] as const) {
			const formatter =
				requireDefined(config).plugins?.datalabels?.formatter;
			if (!formatter) throw new Error('Missing report formatter');
			for (const value of [0, 4, undefined]) {
				const context = {
					dataset: { data: [value], label: 'Friend' },
				} as import('chartjs-plugin-datalabels').Context;
				expect(formatter(value, context)).toBe(
					(value ?? '') + label + ' - Friend',
				);
			}
		}
	});

	it('retries a failed report once on re-entry', () => {
		collection.read.mockReturnValue(throwError(() => new Error('offline')));
		component.refresh();
		expect(component.state().status).toBe('error');
		collection.read
			.mockClear()
			.mockReturnValue(
				of({ totalUsers: 0, referrerCount: [], zipCodeCount: [] }),
			);
		component.ionViewWillEnter();
		expect(collection.read).toHaveBeenCalledTimes(1);
		expect(component.state().status).toBe('ready');
		expect(component.userRecord()?.totalUsers).toBe(0);
		expect(component.referrers()).toEqual([]);
		expect(component.zipCodes()).toEqual([]);
	});
});
