import { AlertController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { AuthService } from '@santashop/core/admin';
import { BehaviorSubject } from 'rxjs';
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	type Mocked,
	vi,
} from 'vitest';
import { TestBed } from '@angular/core/testing';
import { CheckInScan } from './check-in-scan';
import { provideAlertControllerMock, requireDefined } from '../../../../../test-helpers';
import { provideRouter, Router } from '@angular/router';
import { ScannerService } from './scanner.service';
import { RegistrationScanService } from '../../../../shared/services/registration-scan.service';
import { AnalyticsWrapper } from '@santashop/core/admin/firestore';
import { StaffSession } from '../../../../shared/services/staff-session';

describe('CheckInScan', () => {
	let uid: BehaviorSubject<string>;
	let workflow: CheckInScan;
	const resolve = vi.fn();
	const logEventWithParams = vi.fn();
	let scanner: ScannerService;

	const alerts = (): Mocked<AlertController>['create'] =>
		vi.mocked(TestBed.inject(AlertController).create);
	function actionHandler(
		role: string,
	): (value?: Record<string, string>) => unknown {
		const options = requireDefined(alerts().mock.calls.at(-1)?.[0]);
		const action = options.buttons?.find(
			(b) => typeof b !== 'string' && b.role === role,
		);
		if (!action || typeof action === 'string' || !action.handler)
			throw new Error('Missing ' + role + ' action');
		return action.handler;
	}
	async function scan(
		code: string,
		input: 'manual' | 'camera',
	): Promise<void> {
		workflow.ngOnDestroy();
		workflow = TestBed.runInInjectionContext(() => new CheckInScan());
		if (input === 'camera') {
			workflow.submitCameraScan(code);
		} else {
			workflow.enterCodeManually();
			await alerts().mock.results.at(-1)?.value;

			expect(actionHandler('ok')({ 0: code })).toBe(true);
		}
		await Promise.resolve();
	}
	beforeEach(() => {
		uid = new BehaviorSubject('staff-1');
		resolve.mockReset();
		logEventWithParams.mockReset();

		TestBed.configureTestingModule({
			providers: [
				StaffSession,
				{ provide: AuthService, useValue: { uid$: uid } },
				provideAlertControllerMock(),
				ScannerService,
				{
					provide: RegistrationScanService,
					useValue: { resolve },
				},
				{
					provide: AnalyticsWrapper,
					useValue: { logEventWithParams },
				},
				provideRouter([]),
			],
		});
		workflow = TestBed.runInInjectionContext(() => new CheckInScan());
		scanner = TestBed.inject(ScannerService);
	});

	afterEach(() => workflow.ngOnDestroy());

	it('ignores an absent code and normalizes a camera result before resolving it', () => {
		resolve.mockResolvedValueOnce({ disposition: 'not-found' });
		workflow.submitCameraScan();
		expect(resolve).not.toHaveBeenCalled();
		workflow.submitCameraScan('ab12cd3');
		expect(resolve).toHaveBeenCalledExactlyOnceWith({ code: 'AB12CD3', inputMethod: 'camera' });
	});

	it('does not select a camera if staff leave while permissions or device discovery are pending', async () => {
		const devices = [{ deviceId: 'rear', label: 'Rear' } as MediaDeviceInfo];
		const camera = { askForPermission: vi.fn().mockResolvedValue(true), updateVideoInputDevices: vi.fn().mockResolvedValue(devices) };
		await workflow.initializeScanner(camera, () => true);
		expect(camera.updateVideoInputDevices).not.toHaveBeenCalled();
		const cancelled = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
		await workflow.initializeScanner(camera, cancelled);
		expect(scanner.currentDevice()).toBeUndefined();
		await workflow.initializeScanner(camera, () => false);
		expect(scanner.currentDevice()).toBe(devices[0]);
	});

	it('routes both input methods by disposition and records the duplicate time category', async () => {
		const context = TestBed.inject(StaffSession);
		const review = vi.spyOn(context, 'setRegistration');
		const block = vi.spyOn(context, 'setBlockedScan');
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		const categories: Record<string, string> = {
			'duplicate-accidental': 'within_5_minutes',
			'duplicate-risk': 'over_5_minutes',
		};
		const outcomes = [
			'eligible',
			'duplicate-risk',
			'duplicate-accidental',
			'cancelled',
			'incomplete',
			'not-found',
		];
		const code = fc.stringMatching(/^[a-z0-9]{8}$/);
		await fc.assert(
			fc.asyncProperty(
				code,
				fc.constantFrom(...outcomes),
				async (value, disposition) => {
					for (const inputMethod of ['manual', 'camera'] as const) {
						vi.clearAllMocks();
						const uid = 'customer-1';
						const qrcode = value.toUpperCase();
						const missing =
							disposition === 'not-found' ||
							disposition === 'incomplete';
						const result = missing
							? { disposition, customerId: uid }
							: {
									disposition,
									registration: { uid, qrcode },
									attempt: { inputMethod },
								};
						resolve.mockResolvedValue(result);
						await scan(value, inputMethod);
						expect(resolve).toHaveBeenCalledExactlyOnceWith({
							code: qrcode,
							inputMethod,
						});
						expect(logEventWithParams).toHaveBeenCalledWith(
							'admin_registration_scan',
							{
								disposition,
								time_category:
									categories[disposition] ?? 'not_applicable',
							},
						);
						if (disposition === 'eligible') {
							expect(review).toHaveBeenCalledWith(
								{ uid, qrcode },
								inputMethod,
							);
							expect(navigate).toHaveBeenCalledWith([
								'/admin/checkin/review',
							]);
						} else if (!missing) {
							expect(block).toHaveBeenCalledWith(result, qrcode);
							expect(navigate).toHaveBeenCalledWith([
								'/admin/checkin/duplicate',
								uid,
							]);
						} else {
							expect(navigate).not.toHaveBeenCalled();
							const options = alerts().mock.calls.at(-1)?.[0];
							if (disposition === 'incomplete')
								expect(options).toMatchObject({
									header: 'Registration is incomplete',
									message:
										'That registration is incomplete and cannot be checked in.',
								});
							else
								expect(options?.message).toBe(
									'That registration could not be found',
								);
							await actionHandler('search')();
							expect(navigate).toHaveBeenCalledWith([
								'admin/search',
							]);
						}
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 14,
				examples: outcomes.map(
					(outcome) => ['abcdefgh', outcome] as [string, string],
				),
			},
		);
	});
	it('accepts exactly eight ASCII letters or digits, trimming and normalizing before resolution', async () => {
		const alphabet =
			'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
		const codes = fc.oneof(
			fc.stringMatching(/^[A-Za-z0-9]{8}$/),
			fc.string({ maxLength: 12 }),
		);
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		resolve.mockResolvedValue({
			disposition: 'eligible',
			registration: { uid: 'manual-customer' },
		});

		await fc.assert(
			fc.asyncProperty(codes, fc.boolean(), async (code, padded) => {
				workflow.ngOnDestroy();
				workflow = TestBed.runInInjectionContext(() => new CheckInScan());
				vi.clearAllMocks();
				workflow.enterCodeManually();
				await alerts().mock.results.at(-1)?.value;

				const submit = actionHandler('ok');
				const raw = padded ? ' ' + code + ' ' : code;
				const trimmed = raw.trim();
				const eligible =
					trimmed.length === 8 &&
					[...trimmed].every((char) => alphabet.includes(char));
				expect(submit({ 0: raw })).toBe(eligible);
				await Promise.resolve();
				if (eligible) {
					expect(resolve).toHaveBeenCalledExactlyOnceWith({
						code: trimmed.toUpperCase(),
						inputMethod: 'manual',
					});
					expect(navigate).toHaveBeenCalledExactlyOnceWith([
						'/admin/checkin/review',
					]);
				} else {
					expect(resolve).not.toHaveBeenCalled();
					expect(navigate).not.toHaveBeenCalled();
				}
			}),
			{
				seed: 20261210,
				numRuns: 40,
				examples: [
					['', false],
					['XYZ', false],
					['zzzzzzz', false],
					['123456789', false],
					['ABCD!234', false],
					['ABC 1234', false],
					['ÁBCD1234', false],
					['abc12345', false],
					['ABCDEFGH', false],
					['12345678', false],
					['abcd1234', true],
				],
			},
		);
	});

	it('keeps the original method when a late camera event arrives during manual resolution', async () => {
		const context = TestBed.inject(StaffSession);
		vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		let finish!: (result: unknown) => void;
		resolve.mockReturnValueOnce(new Promise((done) => { finish = done; }));
		await scan('MANUAL01', 'manual');
		workflow.submitCameraScan('CAMERA02');
		finish({ disposition: 'eligible', registration: { uid: 'customer-1' } });
		await Promise.resolve();
		expect(resolve).toHaveBeenCalledExactlyOnceWith({ code: 'MANUAL01', inputMethod: 'manual' });
		expect(context.registration()).toMatchObject({ uid: 'customer-1' });
		expect(context.inputMethod()).toBe('manual');
	});

	it('discards a late scan when the staff identity has changed', async () => {
		const router = TestBed.inject(Router);
		const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
		vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
		resolve.mockResolvedValueOnce({ disposition: 'eligible', registration: { uid: 'previous-shopper' } });
		workflow.submitCameraScan('AB12CD34');
		uid.next('staff-2');
		await Promise.resolve();
		expect(TestBed.inject(StaffSession).registration()).toBeUndefined();
		expect(navigate).not.toHaveBeenCalled();
		expect(logEventWithParams).not.toHaveBeenCalled();
	});

	it('surfaces validation errors from the registration resolver', async () => {
		resolve.mockRejectedValueOnce(new Error('Resolver unavailable'));
		await scan('ABCDEFGH', 'camera');
		expect(alerts()).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Unable to validate code',
				message: 'Resolver unavailable',
			}),
		);
	});
	it('requires camera opt-in on every visit and stops forwarding errors while away', async () => {
		const onScanError = vi
			.spyOn(scanner, 'onScanError')
			.mockResolvedValue(undefined);
		expect(workflow.cameraEnabled()).toBe(false);
		workflow.enableCamera();
		workflow.reportError(new Error('Camera unavailable'));
		await Promise.resolve();
		expect(onScanError).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'Camera unavailable' }),
		);
		expect(workflow.cameraEnabled()).toBe(true);

		workflow.ngOnDestroy();
		expect(workflow.cameraEnabled()).toBe(false);
		workflow.reportError(new Error('after leaving'));
		expect(onScanError).toHaveBeenCalledOnce();
		workflow = TestBed.runInInjectionContext(() => new CheckInScan());
		expect(workflow.cameraEnabled()).toBe(false);
	});
});
