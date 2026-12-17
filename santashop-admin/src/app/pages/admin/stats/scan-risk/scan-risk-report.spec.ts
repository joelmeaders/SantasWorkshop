import { settle } from '../../../../../test-helpers';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';
import { ScanRiskReport } from './scan-risk-report';

describe('ScanRiskReport', () => {
	let report: ScanRiskReport;
	const summaries = vi.fn();

	beforeEach(() => {
		summaries.mockReset();
		summaries.mockReturnValue(of([]));
		TestBed.configureTestingModule({
			providers: [
				ScanRiskReport,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{ provide: ScanRiskService, useValue: { summaries } },
			],
		});
		report = TestBed.inject(ScanRiskReport);
	});

	it('limits each page to twenty summaries and marks extra results', async () => {
		await fc.assert(
			fc.asyncProperty(fc.nat(75), async (count) => {
				const rows = Array.from({ length: count }, (_, i) => ({
					customerId: String(i),
				}));
				summaries.mockReturnValue(of(rows));
				report.refresh();
				await settle();
				expect(report.state()).toEqual({
					status: 'ready',
					data: { summaries: rows.slice(0, 20), hasMore: count > 20 },
				});
				expect(summaries).toHaveBeenLastCalledWith(2026, 21);
			}),
			{ seed: 20261213, numRuns: 15, examples: [[0], [20], [21]] },
		);
	});
	it('keeps the expanded page size when retrying a failed refresh', async () => {
		report.loadMore();
		summaries.mockReturnValue(throwError(() => new Error('offline')));
		report.refresh();
		await settle();
		expect(report.state()).toEqual({ status: 'error' });
		summaries.mockClear().mockReturnValue(of([]));
		report.refresh();
		await settle();
		expect(summaries).toHaveBeenCalledExactlyOnceWith(2026, 41);
		expect(report.state()).toEqual({
			status: 'ready',
			data: { summaries: [], hasMore: false },
		});
	});
});
