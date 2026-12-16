import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';
import { ScanRiskPage } from './scan-risk.page';

describe('ScanRiskPage', () => {
	let component: ScanRiskPage;
	const summaries = vi.fn();

	beforeEach(() => {
		summaries.mockReset();
		summaries.mockReturnValue(of([]));
		TestBed.configureTestingModule({
			providers: [
				ScanRiskPage,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{ provide: ScanRiskService, useValue: { summaries } },
			],
		});
		component = TestBed.inject(ScanRiskPage);
	});

	it('limits each page to twenty summaries and marks extra results', () => {
		fc.assert(
			fc.property(fc.nat(75), (count) => {
				const rows = Array.from({ length: count }, (_, i) => ({
					customerId: String(i),
				}));
				summaries.mockReturnValue(of(rows));
				component.refresh();
				expect(component.state()).toEqual({
					status: 'ready',
					data: { summaries: rows.slice(0, 20), hasMore: count > 20 },
				});
				expect(summaries).toHaveBeenLastCalledWith(2026, 21);
			}),
			{ seed: 20261213, numRuns: 15, examples: [[0], [20], [21]] },
		);
	});
	it('keeps the expanded page size when retrying a failed refresh', () => {
		component.loadMore();
		summaries.mockReturnValue(throwError(() => new Error('offline')));
		component.refresh();
		expect(component.state()).toEqual({ status: 'error' });
		summaries.mockClear().mockReturnValue(of([]));
		component.ionViewWillEnter();
		expect(summaries).toHaveBeenCalledExactlyOnceWith(2026, 41);
		expect(component.state()).toEqual({
			status: 'ready',
			data: { summaries: [], hasMore: false },
		});
	});
});
