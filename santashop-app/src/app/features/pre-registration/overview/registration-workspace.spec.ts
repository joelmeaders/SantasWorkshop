import { AlertController, ToastController } from '@santashop/core/ui';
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
import { type Child, DateTimeSlot, Registration, ToyType } from '@santashop/models';
import { BehaviorSubject, defer, Observable, of, throwError } from 'rxjs';
import { RegistrationWorkspace } from './registration-workspace';

import { PreRegistrationService } from '../../../core';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';

describe('RegistrationWorkspace', () => {
	let workspace: RegistrationWorkspace;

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

	const registrationComplete = new BehaviorSubject(false);
	const userRegistration = new BehaviorSubject<Registration | undefined>(
		undefined,
	);
	function updateDraft(change: Partial<Registration>): void {
		userRegistration.next({ uid: 'parent', qrCodeStoragePath: '', ...userRegistration.value, ...change });
	}
	const family = (count: number): Child[] => Array.from({ length: count }, (_, id) => ({
		id, firstName: 'Taylor', lastName: 'Snow', dateOfBirth: new Date(2020, 0, 1), enabled: true,
	}));
	const draft = {
		refresh: vi.fn(),
		hasCheckedIn$: new BehaviorSubject(false),
		identity: (): string | undefined => userRegistration.value?.uid,
		userRegistration$: userRegistration,
		registrationComplete$: registrationComplete,
		saveDraftChild: save,
		deleteDraftChild: remove,
		setDraftAppointment: choose,
		completeRegistration: complete,
	};

	beforeEach(() => {
		vi.resetAllMocks();
		draft.hasCheckedIn$.next(false);
		slots.readMany.mockReturnValue(of([]));
		userRegistration.next(undefined);
		registrationComplete.next(false);
		choose.mockResolvedValue({ data: true });
		save.mockResolvedValue({ data: true });
		alert.onDidDismiss.mockResolvedValue({ role: 'cancel' });
		alerts.create.mockResolvedValue(alert);
		toast.present.mockResolvedValue(undefined);
		toasts.create.mockResolvedValue(toast);
		toasts.dismiss.mockResolvedValue(false);
		TestBed.configureTestingModule({
			providers: [
				RegistrationWorkspace,
				{ provide: TranslateService, useValue: { instant: vi.fn().mockReturnValue('translated') } },

				provideRouter([]),
				{ provide: AuthService, useValue: { changeEmailAddress: vi.fn(), get emailChangeRecovery(): undefined { return undefined; } } },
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
		workspace = TestBed.inject(RegistrationWorkspace);
		TestBed.tick();
	});

	it('refreshes the overview even with available slots, pauses offline and stops after check-in', async () => {
		vi.useFakeTimers();
		const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
		try {
			const read = vi.fn<() => Observable<DateTimeSlot[]>>().mockReturnValueOnce(of([slot])).mockReturnValue(of([]));
			slots.readMany.mockReturnValueOnce(defer(() => read()));
			workspace.retrySchedule();
			TestBed.tick();
			expect(workspace.availableSlots()).toEqual([slot]);
			await vi.advanceTimersByTimeAsync(60_000);
			expect(workspace.availableSlots()).toEqual([]);
			online.mockReturnValue(false);
			await vi.advanceTimersByTimeAsync(120_000);
			expect(read).toHaveBeenCalledTimes(2);
			online.mockReturnValue(true);
			window.dispatchEvent(new Event('online'));
			expect(read).toHaveBeenCalledTimes(3);
			draft.hasCheckedIn$.next(true);
			await vi.advanceTimersByTimeAsync(120_000);
			expect(read).toHaveBeenCalledTimes(3);
		} finally {
			online.mockRestore();
			vi.useRealTimers();
		}
	});

	it('distinguishes a failed schedule read from no openings and retries in chronological order', () => {
		slots.readMany.mockReturnValueOnce(
			throwError(() => new Error('offline')),
		);
		workspace.retrySchedule();
		TestBed.tick();
		expect(workspace.scheduleError()).toBe(true);
		expect(workspace.availableSlots()).toBeUndefined();
		const times = fc.uniqueArray(fc.nat(86_400_000), { maxLength: 10 });
		fc.assert(
			fc.property(times, (offsets) => {
				const appointments = offsets.map((ms) => ({
					...slot,
					id: String(ms),
					dateTime: new Date(slot.dateTime.valueOf() + ms),
				}));
				slots.readMany.mockReturnValueOnce(of(appointments));
				workspace.retrySchedule();
				TestBed.tick();
				expect(workspace.scheduleError()).toBe(false);
				expect(workspace.availableSlots()?.map((s) => s.id)).toEqual(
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
			updateDraft({ children: family(1), dateTimeSlot: slot });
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
			await workspace.submitRegistration();
			expect(toasts.create).toHaveBeenLastCalledWith(
				expect.objectContaining({
					message: catalog.OVERVIEW.APPOINTMENT_REVIEW_REQUIRED,
					color: 'danger',
				}),
			);
			expect(workspace.details.children().length).toBe(1);
			expect(workspace.details.slot()?.id).toBe('slot-1');
			expect(workspace.reviewing()).toBe(false);
			expect(workspace.isSaving()).toBe(false);
		},
	);

	it('accepts one submission and opens the ticket once when Firestore wins the race', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		const response = deferred<{ data: true }>();
		complete.mockReturnValue(response.promise);
		updateDraft({ children: family(1), dateTimeSlot: slot });
		const first = workspace.submitRegistration();
		const duplicate = workspace.submitRegistration();
		updateDraft({ registrationSubmittedOn: new Date() });
		registrationComplete.next(true);
		TestBed.tick();
		expect(navigate).toHaveBeenCalledOnce();
		response.resolve({ data: true });
		await Promise.all([first, duplicate]);
		expect(complete).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['/pre-registration/confirmation']);
		expect(workspace.isSaving()).toBe(false);
	});

	it('ignores a late registration response after an account change', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		updateDraft({ uid: 'first', children: family(1), dateTimeSlot: slot });
		TestBed.tick();
		const response = deferred<{ data: true }>();
		complete.mockReturnValueOnce(response.promise);
		const submit = workspace.submitRegistration();
		userRegistration.next({ uid: 'second' } as Registration);
		registrationComplete.next(true);
		TestBed.tick();
		response.resolve({ data: true });
		await submit;
		expect(navigate).not.toHaveBeenCalled();
		expect(toasts.create).not.toHaveBeenCalled();
		expect(workspace.isSaving()).toBe(false);
	});

	it('stops waiting for a receipt when the shopper leaves the page', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		updateDraft({ children: family(1), dateTimeSlot: slot });
		complete.mockResolvedValue({ data: true });
		const pending = workspace.submitRegistration();
		await vi.waitFor(() => expect(analytics.logEvent).toHaveBeenCalledWith('submit_registration'));
		TestBed.resetTestingModule();
		await pending;
		registrationComplete.next(true);
		expect(navigate).not.toHaveBeenCalled();
		expect(toasts.create).not.toHaveBeenCalled();
	});

	it('keeps a late review from opening the next shopper’s workspace', async () => {
		userRegistration.next({ uid: 'first' } as Registration);
		updateDraft({ children: family(1), dateTimeSlot: slot });
		const response = deferred<{ data: true }>();
		choose.mockReturnValueOnce(response.promise);
		const review = workspace.startReview();
		userRegistration.next({ uid: 'next' } as Registration);
		response.resolve({ data: true });
		await review;
		expect(workspace.reviewing()).toBe(false);
		expect(analytics.logEvent).not.toHaveBeenCalledWith('workspace_review_started');
	});

	it('reuses a completion ID until a committed snapshot or identity change', async () => {
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		complete.mockRejectedValue(new Error('Response lost'));
		const submit = async (): Promise<string> => {
			complete.mockClear();
			await workspace.submitRegistration();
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
						uid, children: family(1), dateTimeSlot: slot,
						emailAddress,
						qrCodeStoragePath: '',
					});
					expect(workspace.emailAddress()).toBe(emailAddress);
					TestBed.tick();
					const id = await submit();
					expect(id).toEqual(expect.any(String));
					for (let i = 0; i < retries; i++)
						expect(await submit()).toBe(id);
					expect(navigate).not.toHaveBeenCalled();
					if (committed) {
						updateDraft({ registrationSubmittedOn: new Date() });
						TestBed.tick();
						expect(navigate).toHaveBeenCalledWith([
							'/pre-registration/confirmation',
						]);
						updateDraft({ registrationSubmittedOn: undefined });
					} else {
						userRegistration.next(undefined);
						expect(workspace.emailAddress()).toBe('');
						TestBed.tick();
						updateDraft({ uid: 'next-' + uid, children: family(1), dateTimeSlot: slot });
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
		updateDraft({ children: family(1), dateTimeSlot: slot });
		const pending = deferred();
		choose.mockReturnValueOnce(pending.promise);
		const review = workspace.startReview();
		workspace.resumeReview();
		pending.resolve();
		await review;
		expect(workspace.reviewing()).toBe(false);
		await workspace.startReview();
		expect(workspace.reviewing()).toBe(true);
		expect(choose).toHaveBeenCalledTimes(2);
	});

	it('requires fresh server validation after returning to the registration', async () => {
		updateDraft({ children: family(1), dateTimeSlot: slot });
		await workspace.startReview();
		expect(workspace.reviewing()).toBe(true);
		expect(analytics.logEvent).toHaveBeenCalledWith(
			'workspace_review_started',
		);
		workspace.resumeReview();
		expect(workspace.reviewExpanded()).toBe(false);
		expect(analytics.logEvent).not.toHaveBeenCalledWith('workspace_review_changes');
		expect(workspace.reviewing()).toBe(false);
		await workspace.startReview();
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
						const next = await workspace.saveChild({ isNew, child });
						expect(next).toBe(failed ? undefined : isNew && another ? 'another' : 'close');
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

	it('does not reopen the editor for another shopper who arrives during the add-another prompt', async () => {
		updateDraft({ uid: 'first' });
		alert.onDidDismiss.mockImplementationOnce(async () => {
			updateDraft({ uid: 'second' });
			return { role: 'confirm' };
		});
		const child = { ...family(1)[0], toyType: ToyType.girl };
		await expect(workspace.saveChild({ child, isNew: true })).resolves.toBeUndefined();
		expect(alert.present).toHaveBeenCalledOnce();
	});

	it('only requests deletion for a child with an ID', async () => {
		const child = {
			firstName: 'Taylor',
			lastName: 'Snow',
			dateOfBirth: new Date(2020, 0, 1),
			enabled: true,
		};
		await workspace.deleteChild(child);
		expect(remove).not.toHaveBeenCalled();
		expect(toasts.create).toHaveBeenCalledWith(
			expect.objectContaining({ color: 'danger' }),
		);
		await workspace.deleteChild({ ...child, id: 7 });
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
					updateDraft({ children: family(count), dateTimeSlot: scheduled ? slot : undefined });
					updateDraft({ registrationSubmittedOn: submitted ? new Date() : undefined });
					expect(workspace.details.canSchedule()).toBe(count > 0);
					expect(workspace.details.canSubmit()).toBe(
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

	it('does not submit an incomplete or already committed registration', async () => {
		for (const draft of [
			{ dateTimeSlot: slot, children: [] },
			{ dateTimeSlot: undefined, children: family(1) },
			{ dateTimeSlot: slot, children: family(1), registrationSubmittedOn: new Date() },
		]) {
			updateDraft(draft);
			workspace.reviewAndSubmit();
			await workspace.startReview();
			await workspace.submitRegistration();
			expect(workspace.reviewExpanded()).toBe(false);
		}
		expect(choose).not.toHaveBeenCalled();
		expect(complete).not.toHaveBeenCalled();
	});

	it('keeps review closed after failed validation and supports editing again after success', async () => {
		updateDraft({ children: family(1), dateTimeSlot: slot });
		choose.mockRejectedValueOnce(new Error('Unavailable'));
		workspace.reviewAndSubmit();
		await vi.waitFor(() => expect(workspace.isSaving()).toBe(false));
		expect(choose).toHaveBeenCalledOnce();
		expect(workspace.reviewExpanded()).toBe(false);
		expect(workspace.reviewing()).toBe(false);
		await workspace.startReview();
		expect(workspace.reviewing()).toBe(true);
		workspace.makeChanges();
		expect(workspace.reviewExpanded()).toBe(false);
		expect(analytics.logEvent).toHaveBeenCalledWith('workspace_review_changes');
		expect(workspace.reviewing()).toBe(false);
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
		await workspace.updateEmailAddress({ emailAddress: recovered.emailAddress, password: 'current-secret' });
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
		await workspace.updateEmailAddress(request);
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
		await workspace.updateEmailAddress(request);
		expect(change).toHaveBeenCalledTimes(2);
		expect(change).toHaveBeenLastCalledWith(
			request.password,
			request.emailAddress,
		);
		expect(analytics.logEvent).toHaveBeenCalledWith(
			'workspace_email_updated',
		);
	});

	it('opens the ticket if a draft edit loses a race with submission elsewhere', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		updateDraft({ children: family(1), dateTimeSlot: slot });
		choose.mockRejectedValueOnce(new Error('Already submitted'));
		const pending = workspace.chooseDateTime(slot);
		updateDraft({ registrationSubmittedOn: new Date() });
		await pending;
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['/pre-registration/confirmation']);
		expect(toasts.create).not.toHaveBeenCalled();
	});

	it('writes only an enabled appointment with an ID and the reviewed instant', async () => {
		await workspace.chooseDateTime();
		expect(choose).not.toHaveBeenCalled();
		await fc.assert(
			fc.asyncProperty(
				fc.option(fc.uuid(), { nil: undefined }),
				fc.boolean(),
				async (id, enabled) => {
					vi.clearAllMocks();
					await workspace.chooseDateTime({ ...slot, id, enabled });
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

		updateDraft({ children: family(1), dateTimeSlot: slot });
		const submission = workspace.submitRegistration();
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
		await workspace.submitRegistration();
		expect(toasts.create).toHaveBeenLastCalledWith(
			expect.objectContaining({ color: 'danger' }),
		);
	});
});
