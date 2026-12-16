import * as fc from 'fast-check';
import { AuthService } from '@santashop/core/admin';
import { of } from 'rxjs';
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
import { ScanPage } from './scan.page';
import {
	provideAlertControllerMock,
	createScannerServiceMock,
	requireDefined,
} from '../../../../../test-helpers';
import { provideRouter } from '@angular/router';
import { ScannerService } from './scanner.service';
import { RegistrationScanService } from '../../../../shared/services/registration-scan.service';
import { AnalyticsWrapper } from '@santashop/core/admin/firestore';
import { firstValueFrom } from 'rxjs';
import { CheckInContextService } from '../../../../shared/services/check-in-context.service';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular/standalone';
class TestScanPage extends ScanPage {
	public readonly scanCode = this.submitCameraScan;
}

describe('ScanPage', () => {
	let component: TestScanPage;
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
		component.ionViewWillLeave();

		component.ionViewWillEnter();
		if (input === 'camera') {
			component.scanCode(code);
		} else {
			component.enterCodeManually();
			await alerts().mock.results.at(-1)?.value;

			expect(actionHandler('ok')({ 0: code })).toBe(true);
		}
		await Promise.resolve();
	}
	beforeEach(() => {
		resolve.mockReset();
		logEventWithParams.mockReset();

		TestBed.configureTestingModule({
			providers: [
				{
					provide: AuthService,
					useValue: { currentUser$: of({ uid: 'staff-1' }) },
				},

				provideAlertControllerMock(),
				{
					provide: ScannerService,
					useFactory: createScannerServiceMock,
				},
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
		component = TestBed.runInInjectionContext(() => new TestScanPage());
		scanner = TestBed.inject(ScannerService);
	});

	afterEach(() => component.ionViewWillLeave());

	it('normalizes a scan code while safely accepting an absent code', async () => {
		await expect(
			firstValueFrom(component.badCodeFilter()),
		).resolves.toBeUndefined();
		await expect(
			firstValueFrom(
				component.badCodeFilter({
					code: 'ab12cd3',
					inputMethod: 'camera',
				}),
			),
		).resolves.toEqual({ code: 'AB12CD3', inputMethod: 'camera' });
	});

	it('forwards camera events to the scanner service while it is inactive', () => {
		const cameras = [
			{
				deviceId: 'rear',
				groupId: 'camera-group',
				kind: 'videoinput',
				label: 'Rear camera',
				toJSON: (): Record<string, never> => ({}),
			},
		] as MediaDeviceInfo[];
		const onCamerasFound = vi.spyOn(scanner, 'onCamerasFound');
		const onDeviceSelectChange = vi.spyOn(scanner, 'onDeviceSelectChange');
		const onDeviceChange = vi.spyOn(scanner, 'onDeviceChange');
		const onHasPermission = vi.spyOn(scanner, 'onHasPermission');

		component.onCamerasFound(cameras);
		component.onDeviceSelectChange({ detail: { value: 'rear' } });
		component.onDeviceChange(cameras[0]);
		component.onHasPermission(true);

		expect(onCamerasFound).toHaveBeenCalledWith(cameras);
		expect(onDeviceSelectChange).toHaveBeenCalledWith({
			detail: { value: 'rear' },
		});
		expect(onDeviceChange).toHaveBeenCalledWith(cameras[0]);
		expect(onHasPermission).toHaveBeenCalledWith(true);
	});

	it('routes both input methods by disposition and records the duplicate time category', async () => {
		const context = TestBed.inject(CheckInContextService);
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
				component.ionViewWillLeave();
				component.ionViewWillEnter();
				vi.clearAllMocks();
				component.enterCodeManually();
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
		const context = TestBed.inject(CheckInContextService);
		vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		let finish!: (result: unknown) => void;
		resolve.mockReturnValueOnce(new Promise((done) => { finish = done; }));
		await scan('MANUAL01', 'manual');
		component.scanCode('CAMERA02');
		finish({ disposition: 'eligible', registration: { uid: 'customer-1' } });
		await Promise.resolve();
		expect(resolve).toHaveBeenCalledExactlyOnceWith({ code: 'MANUAL01', inputMethod: 'manual' });
		expect(await firstValueFrom(context.currentRegistration$)).toMatchObject({ uid: 'customer-1' });
		expect(await firstValueFrom(context.inputMethod$)).toBe('manual');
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
		component.ionViewWillEnter();
		expect(component.cameraEnabled()).toBe(false);
		component.enableCamera();
		component.scanError.next(new Error('Camera unavailable'));
		await Promise.resolve();
		expect(onScanError).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'Camera unavailable' }),
		);
		expect(component.cameraEnabled()).toBe(true);

		component.ionViewWillLeave();
		expect(component.cameraEnabled()).toBe(false);
		component.scanError.next(new Error('after leaving'));
		expect(onScanError).toHaveBeenCalledOnce();
		component.ionViewWillEnter();
		expect(component.cameraEnabled()).toBe(false);
	});
});
