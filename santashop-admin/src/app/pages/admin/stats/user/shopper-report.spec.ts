import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';

import { createReport, settle, type ReportCollection } from '../../../../../test-helpers';
import { ShopperReport } from './shopper-report';
import { UserStats } from '@santashop/models';
import { of, throwError } from 'rxjs';
describe('ShopperReport', () => {
	let report: ShopperReport;

	let collection: ReportCollection<UserStats>;
	beforeEach(() => {
		({ report, collection } = createReport<ShopperReport, UserStats>(
			ShopperReport,
		));
	});

	it('labels the legacy population and clears all tables when the next year has no report', async () => {
		collection.read.mockReturnValue(
			of({
				totalUsers: 2,
				referrerCount: [{ referrer: '', count: 2 }],
				zipCodeCount: [{ zip: '', count: 2 }],
			}),
		);
		report.refresh();
		await settle();
		expect(report.exportContext()).toContainEqual([
			'Includes',
			expect.stringContaining('Older totals may leave out shoppers'),
		]);
		expect(report.exportContext()).toContainEqual([
			'Updated at (UTC)',
			undefined,
		]);
		expect(report.referralRows()).toEqual([['Unknown', 2]]);
		expect(report.zipRows()).toEqual([['Unknown', 2]]);
		collection.read.mockReturnValue(of(undefined));
		report.year.set(2025);
		await settle();
		expect(report.exportContext()).toContainEqual(['Year', 2025]);
		expect(report.referralRows()).toEqual([]);
		expect(report.zipRows()).toEqual([]);
		expect(report.userRecord()).toBeUndefined();
		for (const result of [
			report.referrers,
			report.zipCodes,
			report.signupRows,
		])
			expect(result()).toEqual([]);
		for (const total of [report.zipTotal, report.referralTotal])
			expect(total()).toEqual(['Total', 0]);
	});

	it('charts the ten largest counts and retains every referral and ZIP in exports', async () => {
		const counts = fc.array(fc.integer({ min: 1, max: 20 }), {
			minLength: 1,
			maxLength: 16,
		});
		const check = fc.asyncProperty(counts, async (values) => {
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
					{ dateKey: '2026-09-02', count: 0 },
				],
				signupDatesUnavailable: 0,
				signupDatesOutsideProgramYear: 0,
			};
			collection.read.mockReturnValue(of(data));
			report.refresh();
			await settle();
			expect(report.exportContext()).toContainEqual([
				'Includes',
				'All saved shopper profiles',
			]);
			const ranked = [...rows].sort((a, b) => b.count - a.count);
			for (const [key, chart, table, total] of [
				[
					'referrer',
					report.referrers(),
					report.referralRows(),
					report.referralTotal(),
				],
				[
					'zip',
					report.zipCodes(),
					report.zipRows(),
					report.zipTotal(),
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
			expect(report.signupRows()).toEqual([
				['2026-09-02', 0],
				['2026-09-09', totalUsers + 9],
			]);
			expect(report.signupExportContext()).toContainEqual([
				'Includes',
				'Highest saved shopper count for each profile creation day, including profiles later removed',
			]);
			expect(report.signupExportContext()).toContainEqual([
				'Shopper profiles with missing creation dates',
				0,
			]);
			expect(report.signupExportContext()).toContainEqual([
				'Shopper profiles created in other years',
				0,
			]);
			expect(report.signupExportContext().flat()).not.toContain(
				'All saved shopper profiles',
			);
			expect(report.signupExportContext()).toContainEqual([
				'Counting notes',
				expect.stringContaining('may exceed the current shopper total'),
			]);
		});
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 8,
			examples: [[[3, 8, 5]], [Array(11).fill(1)]],
		});
	});

	it('retries a failed report once on re-entry', async () => {
		collection.read.mockReturnValue(throwError(() => new Error('offline')));
		report.refresh();
		await settle();
		expect(report.state().status).toBe('error');
		collection.read
			.mockClear()
			.mockReturnValue(
				of({ totalUsers: 0, referrerCount: [], zipCodeCount: [] }),
			);
		report.refresh();
		await settle();
		expect(collection.read).toHaveBeenCalledTimes(1);
		expect(report.state().status).toBe('ready');
		expect(report.userRecord()?.totalUsers).toBe(0);
		expect(report.referrers()).toEqual([]);
		expect(report.zipCodes()).toEqual([]);
	});
});
