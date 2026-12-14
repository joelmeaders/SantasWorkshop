import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';
import { ScanRiskDetailPage } from './scan-risk-detail.page';

describe('ScanRiskDetailPage', () => {
	let component: ScanRiskDetailPage;
	const checkIn = vi.fn();
	const attempts = vi.fn();

	beforeEach(() => {
		checkIn.mockReset();
		attempts.mockReset();
		checkIn.mockReturnValue(of(undefined));
		attempts.mockReturnValue(of([]));
		TestBed.configureTestingModule({
			providers: [
				ScanRiskDetailPage,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{
					provide: ActivatedRoute,
					useValue: {
						paramMap: of(convertToParamMap({ uid: 'customer-1' })),
					},
				},
				{ provide: ScanRiskService, useValue: { checkIn, attempts } },
			],
		});
		component = TestBed.inject(ScanRiskDetailPage);
	});

	it('loads the selected customer check-in and risk attempts', () => {
		checkIn.mockReturnValue(of({ id: 'customer-1' }));
		attempts.mockReturnValue(of([{ id: 'attempt-1' }]));
		component.refresh();
		expect(component.state()).toMatchObject({
			status: 'ready',
			checkIn: { id: 'customer-1' },
			attempts: [{ id: 'attempt-1' }],
		});
		expect(checkIn).toHaveBeenCalledWith('customer-1');
		expect(attempts).toHaveBeenCalledWith(2026, 'customer-1');
	});

	it.each(['checkIn', 'attempts'] as const)(
		'retries both timeline reads after a failed %s',
		(source) => {
			({ checkIn, attempts })[source].mockReturnValueOnce(
				throwError(() => new Error('offline')),
			);
			component.refresh();
			expect(component.state()).toEqual({ status: 'error' });
			vi.clearAllMocks();
			component.ionViewWillEnter();
			expect(checkIn).toHaveBeenCalledExactlyOnceWith('customer-1');
			expect(attempts).toHaveBeenCalledExactlyOnceWith(
				2026,
				'customer-1',
			);
			expect(component.state()).toMatchObject({
				status: 'ready',
				attempts: [],
			});
		},
	);
});
