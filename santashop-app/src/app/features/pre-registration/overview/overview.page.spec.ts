import { deferred } from '../../../../../../test-helpers/vitest';
import * as fc from 'fast-check';

import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { provideRouter, Router } from '@angular/router';
import {
	AnalyticsWrapper,
	AuthService,
	FireRepoLite,
	PROGRAM_YEAR,
} from '@santashop/core';
import { DateTimeSlot, Registration, ToyType } from '@santashop/models';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { AlertController, ToastController } from '@ionic/angular/standalone';
import {
	provideTranslateServiceMock,
	provideAuthMock,
	provideFirestoreMock,
	provideFunctionsMock,
	provideStorageMock,
	provideActivatedRouteMock,
} from '../../../../test-helpers';
import { OverviewPage } from './overview.page';

import { PreRegistrationService } from '../../../core';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';

describe('OverviewPage', () => {
	let component: OverviewPage;

	const alert = { present: vi.fn(), onDidDismiss: vi.fn() };
	const alerts = { create: vi.fn() };
	const toast = { present: vi.fn() };
	const toasts = { create: vi.fn(), dismiss: vi.fn() };
	const analytics = { logEvent: vi.fn(), logEventWithParams: vi.fn() };
	const slot = {
		id: 'slot-1',
		enabled: true,
		dateTime: new Date('2025-12-10T18:00:00Z'),
	} as DateTimeSlot;
	const slots = { readMany: vi.fn<() => Observable<DateTimeSlot[]>>() };
	const complete = vi.fn();
	const choose = vi.fn();
	const save = vi.fn();
	const remove = vi.fn();

	const childCount = new BehaviorSubject(0);
	const dateTimeSlot = new BehaviorSubject<DateTimeSlot | undefined>(
		undefined,
	);
	const registrationComplete = new BehaviorSubject(false);
	const registrationSubmitted = new BehaviorSubject(false);
	const userRegistration = new BehaviorSubject<Registration | undefined>(
		undefined,
	);
	const draft = {
		get currentIdentityKey(): string | undefined { return userRegistration.value?.uid; },
		userRegistration$: userRegistration,
		children$: of([]),
		childCount$: childCount,
		dateTimeSlot$: dateTimeSlot,
		registrationComplete$: registrationComplete,
		registrationSubmitted$: registrationSubmitted,
		noErrorsInChildren$: of(true),
		saveDraftChild: save,
		deleteDraftChild: remove,
		setDraftAppointment: choose,
		completeRegistration: complete,
	};

	beforeEach(() => {
		vi.resetAllMocks();
		slots.readMany.mockReturnValue(of([]));
		userRegistration.next(undefined);
		childCount.next(0);
		dateTimeSlot.next(undefined);
		registrationComplete.next(false);
		registrationSubmitted.next(false);
		choose.mockResolvedValue({ data: true });
		save.mockResolvedValue({ data: true });
		alert.onDidDismiss.mockResolvedValue({ role: 'cancel' });
		alerts.create.mockResolvedValue(alert);
		toast.present.mockResolvedValue(undefined);
		toasts.create.mockResolvedValue(toast);
		toasts.dismiss.mockResolvedValue(false);
		TestBed.configureTestingModule({
			providers: [
				OverviewPage,
				provideAuthMock(),
				provideFirestoreMock(),
				provideFunctionsMock(),
				provideStorageMock(),
				provideActivatedRouteMock(),
				provideTranslateServiceMock(),

				provideRouter([]),
				{ provide: AlertController, useValue: alerts },
				{ provide: ToastController, useValue: toasts },
				{ provide: AnalyticsWrapper, useValue: analytics },
				{ provide: PreRegistrationService, useValue: draft },
				{
					provide: FireRepoLite,
					useValue: { collection: (): typeof slots => slots },
				},
				{ provide: PROGRAM_YEAR, useValue: 2025 },
			],
		});
		component = TestBed.inject(OverviewPage);
		TestBed.tick();
	});

	it('distinguishes a failed schedule read from no openings and retries in chronological order', () => {
		slots.readMany.mockReturnValueOnce(
			throwError(() => new Error('offline')),
		);
		component.retrySchedule();
		expect(component.scheduleError()).toBe(true);
		expect(component.availableSlots()).toBeUndefined();
		const times = fc.uniqueArray(fc.nat(86_400_000), { maxLength: 10 });
		fc.assert(
			fc.property(times, (offsets) => {
				const appointments = offsets.map((ms) => ({
					...slot,
					id: String(ms),
					dateTime: new Date(slot.dateTime.valueOf() + ms),
				}));
				slots.readMany.mockReturnValueOnce(of(appointments));
				component.retrySchedule();
				expect(component.scheduleError()).toBe(false);
				expect(component.availableSlots()?.map((s) => s.id)).toEqual(
					[...offsets].sort((a, b) => a - b).map(String),
				);
			}),
			{ seed: 20261213, numRuns: 12, examples: [[[]], [[10, 2, 0]]] },
		);
	});
	it.each([
		['en', en],
		['es', es],
	] as const)(
		'preserves the draft after an appointment conflict and reports the %s recovery message',
		async (_language, catalog) => {
			childCount.next(1);
			dateTimeSlot.next(slot);
			TestBed.tick();
			const translate = TestBed.inject(TranslateService);
			vi.mocked(translate.instant).mockImplementation((key) =>
				key === 'OVERVIEW.APPOINTMENT_REVIEW_REQUIRED'
					? catalog.OVERVIEW.APPOINTMENT_REVIEW_REQUIRED
					: 'translated',
			);
			complete.mockRejectedValue({
				details: { reason: 'appointment-review-required' },
			});
			await component.submitRegistration();
			expect(toasts.create).toHaveBeenLastCalledWith(
				expect.objectContaining({
					message: catalog.OVERVIEW.APPOINTMENT_REVIEW_REQUIRED,
					color: 'danger',
				}),
			);
			expect(childCount.value).toBe(1);
			expect(dateTimeSlot.value?.id).toBe('slot-1');
			expect(component.reviewing()).toBe(false);
			expect(component.isSaving()).toBe(false);
		},
	);

	it('accepts one submission and opens the ticket once when Firestore wins the race', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		const response = deferred<{ data: true }>();
		complete.mockReturnValue(response.promise);
		const first = component.submitRegistration();
		const duplicate = component.submitRegistration();

		registrationSubmitted.next(true);
		registrationComplete.next(true);
		TestBed.tick();
		response.resolve({ data: true });
		await Promise.all([first, duplicate]);
		expect(complete).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['/pre-registration/confirmation']);
		expect(component.isSaving()).toBe(false);
	});

	it('ignores a late registration response after an account change', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		userRegistration.next({ uid: 'first' } as Registration);
		TestBed.tick();
		const response = deferred<{ data: true }>();
		complete.mockReturnValueOnce(response.promise);
		const submit = component.submitRegistration();
		userRegistration.next({ uid: 'second' } as Registration);
		registrationComplete.next(true);
		TestBed.tick();
		response.resolve({ data: true });
		await submit;
		expect(navigate).not.toHaveBeenCalled();
		expect(toasts.create).not.toHaveBeenCalled();
		expect(component.isSaving()).toBe(false);
	});

	it('keeps a late review from opening the next shopper’s workspace', async () => {
		userRegistration.next({ uid: 'first' } as Registration);
		dateTimeSlot.next(slot);
		const response = deferred<{ data: true }>();
		choose.mockReturnValueOnce(response.promise);
		const review = component.startReview();
		userRegistration.next({ uid: 'next' } as Registration);
		response.resolve({ data: true });
		await review;
		expect(component.reviewing()).toBe(false);
		expect(analytics.logEvent).not.toHaveBeenCalledWith('workspace_review_started');
	});

	it('reuses a completion ID until a committed snapshot or identity change', async () => {
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		complete.mockRejectedValue(new Error('Response lost'));
		const submit = async (): Promise<string> => {
			complete.mockClear();
			await component.submitRegistration();
			expect(complete).toHaveBeenCalledOnce();
			return complete.mock.calls[0][0].mutationId;
		};
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				fc.integer({ min: 1, max: 4 }),
				fc.boolean(),
				async (uid, retries, committed) => {
					navigate.mockClear();
					const emailAddress = uid + '@example.com';
					userRegistration.next({
						uid,
						emailAddress,
						qrCodeStoragePath: '',
					});
					expect(component.emailAddress()).toBe(emailAddress);
					TestBed.tick();
					const id = await submit();
					expect(id).toEqual(expect.any(String));
					for (let i = 0; i < retries; i++)
						expect(await submit()).toBe(id);
					expect(navigate).not.toHaveBeenCalled();
					if (committed) {
						registrationSubmitted.next(true);
						TestBed.tick();
						expect(navigate).toHaveBeenCalledWith([
							'/pre-registration/confirmation',
						]);
						registrationSubmitted.next(false);
					} else {
						userRegistration.next(undefined);
						expect(component.emailAddress()).toBe('');
						TestBed.tick();
						userRegistration.next({
							uid: 'next-' + uid,
						} as Registration);
					}
					TestBed.tick();
					expect(await submit()).not.toBe(id);
				},
			),
			{
				seed: 20261213,
				numRuns: 8,
				examples: [
					['first', 1, true],
					['second', 1, false],
				],
			},
		);
	});

	it('requires new validation if the shopper returns before the review request finishes', async () => {
		dateTimeSlot.next(slot);
		const pending = deferred();
		choose.mockReturnValueOnce(pending.promise);
		const review = component.startReview();
		component.ionViewWillEnter();
		pending.resolve();
		await review;
		expect(component.reviewing()).toBe(false);
		await component.startReview();
		expect(component.reviewing()).toBe(true);
		expect(choose).toHaveBeenCalledTimes(2);
	});

	it('requires fresh server validation after returning to the registration', async () => {
		childCount.next(1);
		dateTimeSlot.next(slot);
		await component.startReview();
		expect(component.reviewing()).toBe(true);
		expect(analytics.logEvent).toHaveBeenCalledWith(
			'workspace_review_started',
		);
		component.ionViewWillEnter();
		expect(component.reviewing()).toBe(false);
		await component.startReview();
		expect(choose).toHaveBeenCalledTimes(2);
		expect(choose).toHaveBeenLastCalledWith(
			expect.objectContaining({
				slotId: 'slot-1',
				reviewedDateTime: '2025-12-10T18:00:00.000Z',
			}),
		);
	});

	it('validates children against the configured year and prompts only after a successful addition', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date(2040, 0, 1));

		try {
			const years = fc.integer({ min: 2014, max: 2022 });
			await fc.assert(
				fc.asyncProperty(
					years,
					fc.boolean(),
					fc.boolean(),
					fc.boolean(),
					async (year, isNew, another, failed) => {
						vi.clearAllMocks();
						const child = {
							id: year,
							firstName: 'Taylor',
							lastName: 'Snow',
							dateOfBirth: new Date(year, 0, 1),
							toyType: ToyType.girl,
							enabled: true,
							programYearAdded: 2025,
						};
						alert.onDidDismiss.mockResolvedValue({
							role: another ? 'confirm' : 'cancel',
						});
						if (failed)
							save.mockRejectedValueOnce(
								new Error('Unable to save child.'),
							);
						await component.saveChild({ isNew, child });
						expect(save).toHaveBeenCalledOnce();
						expect(
							TestBed.inject(TranslateService).instant,
						).toHaveBeenCalledWith('OVERVIEW.CHILD_SAVED');
						expect(toasts.create).toHaveBeenCalledWith(
							expect.objectContaining({
								message: failed
									? 'Unable to save child.'
									: 'translated',
								color: failed ? 'danger' : 'success',
							}),
						);
						expect(toast.present).toHaveBeenCalled();
						const prompted = Number(isNew && !failed);
						expect(alerts.create).toHaveBeenCalledTimes(prompted);
						expect(alert.present).toHaveBeenCalledTimes(prompted);
						expect(alert.onDidDismiss).toHaveBeenCalledTimes(
							prompted,
						);
						if (!failed) {
							expect(
								analytics.logEventWithParams,
							).toHaveBeenCalledWith('workspace_child_saved', {
								action: isNew ? 'added' : 'edited',
							});
							expect(save).toHaveBeenCalledWith({
								mutationId: expect.any(String),
								child: expect.objectContaining({
									id: year,
									programYearAdded: 2025,
								}),
							});
						}
					},
				),
				{
					seed: 20261213,
					numRuns: 12,
					examples: [
						[2020, true, false, false],
						[2021, false, false, true],
						[2014, false, false, false],
						[2020, true, true, false],
					],
				},
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it('only requests deletion for a child with an ID', async () => {
		const child = {
			firstName: 'Taylor',
			lastName: 'Snow',
			dateOfBirth: new Date(2020, 0, 1),
			enabled: true,
		};
		await component.deleteChild(child);
		expect(remove).not.toHaveBeenCalled();
		expect(toasts.create).toHaveBeenCalledWith(
			expect.objectContaining({ color: 'danger' }),
		);
		await component.deleteChild({ ...child, id: 7 });
		expect(remove).toHaveBeenCalledWith({
			childId: 7,
			mutationId: expect.any(String),
		});
		expect(analytics.logEvent).toHaveBeenCalledWith(
			'workspace_child_removed',
		);
	});
	it('requires a valid child and appointment to review an unsubmitted draft', () => {
		fc.assert(
			fc.property(
				fc.nat(10),
				fc.boolean(),
				fc.boolean(),
				(count, scheduled, submitted) => {
					childCount.next(count);
					dateTimeSlot.next(scheduled ? slot : undefined);
					registrationSubmitted.next(submitted);
					expect(component.canChooseDateTime()).toBe(count > 0);
					expect(component.canSubmit()).toBe(
						count > 0 && scheduled && !submitted,
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					[0, true, false],
					[1, true, false],
					[1, false, false],
					[2, true, true],
				],
			},
		);
	});

	it('keeps review closed after failed validation and supports editing again after success', async () => {
		childCount.next(1);
		dateTimeSlot.next(slot);
		choose.mockRejectedValueOnce(new Error('Unavailable'));
		await component.startReview();
		expect(component.reviewing()).toBe(false);
		expect(component.isSaving()).toBe(false);
		await component.startReview();
		expect(component.reviewing()).toBe(true);
		component.makeChanges();
		expect(component.reviewing()).toBe(false);
	});

	it('keeps the remediation for a partially changed email after reauthentication', async () => {
		const auth = TestBed.inject(AuthService);
		const router = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
		const recovered = { uid: 'customer', emailAddress: 'next@example.com' };
		const message = 'Please save the same email again.';
		vi.spyOn(auth, 'emailChangeRecovery', 'get').mockReturnValue(recovered);
		vi.spyOn(auth, 'changeEmailAddress').mockImplementationOnce(async () => {
			userRegistration.next({ uid: recovered.uid } as Registration);
			throw Object.assign(new Error(message), { emailChangeRecovery: recovered });
		});
		await component.updateEmailAddress({ emailAddress: recovered.emailAddress, password: 'current-secret' });
		expect(router).toHaveBeenCalledWith('/pre-registration/profile', expect.objectContaining({ replaceUrl: true }));
		expect(toasts.create).toHaveBeenCalledWith(expect.objectContaining({ color: 'danger', message }));
	});

	it('reports a partial email change and retries with the same credentials', async () => {
		const auth = TestBed.inject(AuthService);
		const change = vi.spyOn(auth, 'changeEmailAddress');
		change
			.mockRejectedValueOnce(
				new Error(
					'Your sign-in email is next@example.com. Save the same email again.',
				),
			)
			.mockResolvedValue(undefined);

		const request = {
			emailAddress: 'next@example.com',
			password: 'current-secret',
		};
		await component.updateEmailAddress(request);
		expect(change).toHaveBeenCalledWith(
			request.password,
			request.emailAddress,
		);
		expect(toasts.create).toHaveBeenLastCalledWith(
			expect.objectContaining({
				color: 'danger',
				message: expect.stringContaining('Save the same email again'),
			}),
		);
		await component.updateEmailAddress(request);
		expect(change).toHaveBeenCalledTimes(2);
		expect(change).toHaveBeenLastCalledWith(
			request.password,
			request.emailAddress,
		);
		expect(analytics.logEvent).toHaveBeenCalledWith(
			'workspace_email_updated',
		);
	});

	it('writes only an enabled appointment with an ID and the reviewed instant', async () => {
		await component.chooseDateTime();
		expect(choose).not.toHaveBeenCalled();
		await fc.assert(
			fc.asyncProperty(
				fc.option(fc.uuid(), { nil: undefined }),
				fc.boolean(),
				async (id, enabled) => {
					vi.clearAllMocks();
					await component.chooseDateTime({ ...slot, id, enabled });
					if (id && enabled) {
						expect(choose).toHaveBeenCalledExactlyOnceWith({
							slotId: id,
							mutationId: expect.any(String),
							reviewedDateTime: slot.dateTime.toISOString(),
						});
						expect(toasts.create).toHaveBeenCalledWith(
							expect.objectContaining({
								message: 'translated',
								color: 'success',
							}),
						);
					} else {
						expect(choose).not.toHaveBeenCalled();
						expect(toasts.create).toHaveBeenCalledWith(
							expect.objectContaining({
								message: 'translated',
								color: 'danger',
							}),
						);
						expect(
							TestBed.inject(TranslateService).instant,
						).toHaveBeenCalledWith(
							'OVERVIEW.APPOINTMENT_UNAVAILABLE',
						);
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 10,
				examples: [
					['slot-1', true],
					['slot-2', false],
					[undefined, true],
				],
			},
		);
	});

	it('navigates after a successful submission and keeps the workspace open on failure', async (): Promise<void> => {
		const router = TestBed.inject(Router);
		const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
		complete.mockResolvedValue({
			data: true,
		});

		const submission = component.submitRegistration();
		await Promise.resolve();
		expect(navigate).not.toHaveBeenCalled();
		registrationComplete.next(true);
		await submission;

		expect(navigate).toHaveBeenCalledWith([
			'/pre-registration/confirmation',
		]);
		registrationComplete.next(false);
		complete.mockResolvedValue({
			data: false,
		});
		await component.submitRegistration();
		expect(toasts.create).toHaveBeenLastCalledWith(
			expect.objectContaining({ color: 'danger' }),
		);
	});
});
