import * as fc from 'fast-check';
import { AuthService } from '@santashop/core/admin';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { BlockedScan } from './blocked-scan';
import { Router } from '@angular/router';
import { AnalyticsWrapper } from '@santashop/core/admin/firestore';
import { StaffSession } from '../../../../shared/services/staff-session';

describe('BlockedScan', () => {
	let scan: BlockedScan;

	const logEventWithParams = vi.fn();

	beforeEach(() => {
		logEventWithParams.mockClear();
		TestBed.configureTestingModule({
			providers: [
				BlockedScan,
				{ provide: Router, useValue: { navigate: vi.fn() } },
				StaffSession,
				{ provide: AuthService, useValue: { uid$: of('staff-1') } },

				{ provide: AnalyticsWrapper, useValue: { logEventWithParams } },
			],
		});
		scan = TestBed.inject(BlockedScan);
	});

	it('normalizes dates and exposes only the name and child count in duplicate details', () => {
		const context = TestBed.inject(StaffSession);
		context.setBlockedScan({
			disposition: 'duplicate-risk',
			registration: {
				uid: 'customer-1',
				firstName: '  Casey ',
				lastName: 'Checkin',
				qrcode: 'TESTCODE',
				children: [],
				emailAddress: 'family@example.test',
			} as never,
			attempt: {
				inputMethod: 'manual',
				scannedOn: {
					toDate: (): Date => new Date('2026-12-10T10:00:00Z'),
				},
				priorEventOn: new Date('2026-12-10T09:45:00Z'),
			} as never,
		});

		expect(scan.result()?.details).toEqual({
			name: 'Casey Checkin',
			childCount: 0,
		});
		expect(scan.result()).toMatchObject({
			code: 'TESTCODE',
			attempt: {
				scannedOn: new Date('2026-12-10T10:00:00Z'),
				priorEventOn: new Date('2026-12-10T09:45:00Z'),
			},
		});
		TestBed.tick();
		expect(logEventWithParams).toHaveBeenCalledWith(
			'admin_blocked_scan_view',
			{
				disposition: 'duplicate-risk',
			},
		);
	});

	it('reveals customer details only when a scanned alias still matches the same cancellation', () => {
		const context = TestBed.inject(StaffSession);
		const cancelledOn = new Date('2026-12-11T16:00:00Z');
		fc.assert(
			fc.property(
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				(rebooked, original, replacement, sameTime) => {
					context.setBlockedScan(
						{
							disposition: 'cancelled',
							registration: {
								uid: 'customer',
								firstName: 'Casey',
								lastName: 'Checkin',
								qrcode: 'NEWCODE1',
								children: [],
								cancelledOn,
								registrationSubmittedOn: rebooked
									? new Date()
									: undefined,
							} as never,
							attempt: {
								inputMethod: 'manual',
								priorEventOn: {},
							} as never,
							cancellation: {
								supersededConfirmationCode: original
									? 'OLDCODE1'
									: 'OTHERQR1',
								replacementConfirmationCode: replacement
									? 'NEWCODE1'
									: 'OTHERQR2',
								cancelledOn: new Date(
									cancelledOn.valueOf() + Number(!sameTime),
								),
							} as never,
						},
						'OLDCODE1',
					);
					const result = scan.result();
					expect(result?.code).toBe('OLDCODE1');
					expect(result?.attempt.priorEventOn).toBeUndefined();
					expect(result?.details).toEqual(
						!rebooked && original && replacement && sameTime
							? { name: 'Casey Checkin', childCount: 0 }
							: undefined,
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 24,
				examples: [
					[false, true, true, true],
					[true, true, true, true],
					[false, true, false, true],
					[false, true, true, false],
					[false, false, true, true],
				],
			},
		);
	});

	it('clears the current blocked scan before returning to the scanner', async () => {
		const context = TestBed.inject(StaffSession);
		context.setBlockedScan({
			disposition: 'cancelled',
			registration: { uid: 'customer-1' } as never,
			attempt: { inputMethod: 'camera' } as never,
		});

		await scan.startOver();
		expect(scan.result()).toBeUndefined();

		expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith([
			'/admin/checkin/scan',
		]);
	});
});
