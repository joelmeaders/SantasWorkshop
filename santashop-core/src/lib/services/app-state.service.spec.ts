import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AppStateService } from './app-state.service';
import { PUBLIC_PARAMETERS_SOURCE } from '../tokens';
import { Observable, Subject, throwError } from 'rxjs';
import type { PublicParameters, WaitingListSettings } from '@santashop/models';

describe('AppStateService', () => {
	let service: AppStateService;
	let publicParameters$: Subject<PublicParameters | null>;

	const parameters = (
		overrides: Partial<PublicParameters> = {},
	): PublicParameters =>
		({
			admin: {
				preRegistrationEnabled: true,
				onsiteRegistrationEnabled: true,
				checkinEnabled: true,
				allowCancelRegistration: true,
				allowChangeRegistration: true,
			},
			maintenanceModeEnabled: true,
			registrationEnabled: true,
			weatherModeEnabled: true,
			createAccountEnabled: true,
			messageEn: 'Hello',
			messageEs: 'Hola',
			globalAlert: { messageEn: 'Alert' },
			...overrides,
		}) as PublicParameters;

	beforeEach(() => {
		publicParameters$ = new Subject<PublicParameters | null>();
		TestBed.configureTestingModule({
			providers: [
				AppStateService,
				{
					provide: PUBLIC_PARAMETERS_SOURCE,
					useValue: { publicParameters$: publicParameters$ },
				},
			],
		});
		service = TestBed.inject(AppStateService);
	});

	afterEach(() => TestBed.resetTestingModule());

	it('does not refresh consent when unchanged waiting-list flags arrive', () => {
		TestBed.resetTestingModule();
		const waitingListSettings$ = new Subject<WaitingListSettings>();
		TestBed.configureTestingModule({
			providers: [
				AppStateService,
				{
					provide: PUBLIC_PARAMETERS_SOURCE,
					useValue: { publicParameters$, waitingListSettings$ },
				},
			],
		});
		const received: WaitingListSettings[] = [];
		TestBed.inject(AppStateService).waitingListSettings$.subscribe(
			(value) => received.push(value),
		);
		waitingListSettings$.next({
			joiningEnabled: true,
			emailSendingEnabled: false,
		});
		waitingListSettings$.next({
			joiningEnabled: true,
			emailSendingEnabled: false,
		});
		waitingListSettings$.next({
			joiningEnabled: false,
			emailSendingEnabled: false,
		});
		expect(received).toEqual([
			{ joiningEnabled: true, emailSendingEnabled: false },
			{ joiningEnabled: false, emailSendingEnabled: false },
		]);
	});

	it('maps independent public and admin flags from a shared parameter document', () => {
		const streams = [
			service.preRegistrationEnabled$,
			service.onsiteRegistrationEnabled$,
			service.checkinEnabled$,
			service.allowCancelRegistration$,
			service.allowChangeRegistration$,
			service.isMaintenanceModeEnabled$,
			service.isRegistrationEnabled$,
			service.shopClosedWeather$,
			service.createAccountEnabled$,
		];
		const values: boolean[][] = streams.map(() => []);
		streams.forEach((stream, index) =>
			stream.subscribe((value) => values[index].push(value)),
		);
		expect(values).toEqual([
			[false],
			[false],
			[false],
			[false],
			[false],
			[],
			[],
			[],
			[],
		]);
		fc.assert(
			fc.property(
				fc.array(fc.boolean(), { minLength: 9, maxLength: 9 }),
				(flags) => {
					const [
						preRegistrationEnabled,
						onsiteRegistrationEnabled,
						checkinEnabled,
						allowCancelRegistration,
						allowChangeRegistration,
						maintenanceModeEnabled,
						registrationEnabled,
						weatherModeEnabled,
						createAccountEnabled,
					] = flags;
					publicParameters$.next(
						parameters({
							admin: {
								preRegistrationEnabled,
								onsiteRegistrationEnabled,
								checkinEnabled,
								allowCancelRegistration,
								allowChangeRegistration,
							},
							maintenanceModeEnabled,
							registrationEnabled,
							weatherModeEnabled,
							createAccountEnabled,
						}),
					);
					expect(values.map((history) => history.at(-1))).toEqual(
						flags,
					);
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: [
					[Array(9).fill(true)],
					[Array(9).fill(false)],
					...Array.from({ length: 9 }, (_, enabled): [boolean[]] => [
						Array.from(
							{ length: 9 },
							(_, index) => index === enabled,
						),
					]),
				],
			},
		);
	});

	it('waits for startup and selects one operational notice per settings snapshot', () => {
		TestBed.resetTestingModule();
		const startupSettled$ = new Subject<void>();
		TestBed.configureTestingModule({
			providers: [
				AppStateService,
				{
					provide: PUBLIC_PARAMETERS_SOURCE,
					useValue: { publicParameters$, startupSettled$ },
				},
			],
		});
		const notices: (string | undefined)[] = [];
		TestBed.inject(AppStateService).operationalNotice$.subscribe((notice) =>
			notices.push(notice),
		);

		publicParameters$.next(parameters({ registrationEnabled: false }));
		const open = parameters({
			maintenanceModeEnabled: false,
			weatherModeEnabled: false,
		});
		publicParameters$.next(open);
		expect(notices).toEqual([]);

		startupSettled$.next();
		publicParameters$.next(parameters({ registrationEnabled: false }));
		publicParameters$.next(open);
		publicParameters$.next({
			...open,
			weatherModeEnabled: true,
			registrationEnabled: false,
		});
		publicParameters$.next({ ...open, registrationEnabled: false });
		expect(notices).toEqual([
			undefined,
			'maintenance',
			undefined,
			'weather',
			'registration-closed',
		]);
	});

	it('deduplicates identical documents and exposes localized messages and alerts', () => {
		const registrations: boolean[] = [];
		const messages: unknown[] = [];
		const alerts: unknown[] = [];
		service.isRegistrationEnabled$.subscribe((value) =>
			registrations.push(value),
		);
		service.messageDoc$.subscribe((value) => messages.push(value));
		service.globalAlert$.subscribe((value) => alerts.push(value));
		const value = parameters();
		publicParameters$.next(value);
		publicParameters$.next({ ...value });

		expect(registrations).toEqual([true]);
		expect(messages).toEqual([{ messageEn: 'Hello', messageEs: 'Hola' }]);
		expect(alerts).toEqual([{ messageEn: 'Alert' }]);
	});

	it('falls back to false for admin flags when the parameter stream fails', () => {
		TestBed.resetTestingModule();
		TestBed.configureTestingModule({
			providers: [
				AppStateService,
				{
					provide: PUBLIC_PARAMETERS_SOURCE,
					useValue: {
						publicParameters$: throwError(
							() => new Error('offline'),
						) as Observable<never>,
					},
				},
			],
		});
		const errorService = TestBed.inject(AppStateService);
		const values: boolean[] = [];
		errorService.checkinEnabled$.subscribe((value) => values.push(value));
		expect(values).toEqual([false, false]);
	});

	it('stops active parameter subscriptions when destroyed', () => {
		const values: boolean[] = [];
		service.isRegistrationEnabled$.subscribe((value) => values.push(value));
		service.ngOnDestroy();
		publicParameters$.next(parameters());
		expect(values).toEqual([]);
	});
});
