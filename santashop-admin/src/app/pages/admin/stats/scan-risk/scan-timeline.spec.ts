import { settle } from '../../../../../test-helpers';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';
import { ScanTimeline } from './scan-timeline';

describe('ScanTimeline', () => {
	let report: ScanTimeline;
	const checkIn = vi.fn();
	const attempts = vi.fn();
	const params = new BehaviorSubject(convertToParamMap({ uid: 'customer-1' }));

	beforeEach(() => {
		params.next(convertToParamMap({ uid: 'customer-1' }));
		checkIn.mockReset();
		attempts.mockReset();
		checkIn.mockReturnValue(of(undefined));
		attempts.mockReturnValue(of([]));
		TestBed.configureTestingModule({
			providers: [
				ScanTimeline,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{
					provide: ActivatedRoute,
					useValue: { paramMap: params },
				},
				{ provide: ScanRiskService, useValue: { checkIn, attempts } },
			],
		});
		report = TestBed.inject(ScanTimeline);
	});

	it('loads the selected customer check-in and risk attempts', async () => {
		checkIn.mockReturnValue(of({ id: 'customer-1' }));
		attempts.mockReturnValue(of([{ id: 'attempt-1' }]));
		report.refresh();
		await settle();
		expect(report.state()).toMatchObject({
			status: 'ready',
			data: { checkIn: { id: 'customer-1' }, attempts: [{ id: 'attempt-1' }] },
		});
		expect(checkIn).toHaveBeenCalledWith('customer-1');
		expect(attempts).toHaveBeenCalledWith(2026, 'customer-1');
	});

	it('recovers on navigation and ignores late results for a previous shopper', async () => {
		const pending = new Subject<{ id: string }[]>();
		attempts.mockReturnValueOnce(throwError(() => new Error('offline')))
			.mockReturnValueOnce(pending)
			.mockReturnValueOnce(of([{ id: 'current' }]));
		report.refresh();
		await settle();
		expect(report.state().status).toBe('error');
		params.next(convertToParamMap({ uid: 'customer-2' }));
		TestBed.tick();
		expect(report.state()).toEqual({ status: 'loading' });
		params.next(convertToParamMap({ uid: 'customer-3' }));
		await settle();
		pending.next([{ id: 'late' }]);
		expect(attempts).toHaveBeenLastCalledWith(2026, 'customer-3');
		expect(report.state()).toEqual({
			status: 'ready',
			data: { checkIn: undefined, attempts: [{ id: 'current' }] },
		});
	});

	it.each(['checkIn', 'attempts'] as const)(
		'retries both timeline reads after a failed %s',
		async (source) => {
			({ checkIn, attempts })[source].mockReturnValueOnce(
				throwError(() => new Error('offline')),
			);
			report.refresh();
			await settle();
			expect(report.state()).toEqual({ status: 'error' });
			vi.clearAllMocks();
			report.refresh();
			await settle();
			expect(checkIn).toHaveBeenCalledExactlyOnceWith('customer-1');
			expect(attempts).toHaveBeenCalledExactlyOnceWith(
				2026,
				'customer-1',
			);
			expect(report.state()).toMatchObject({
				status: 'ready',
				data: { attempts: [] },
			});
		},
	);
});
