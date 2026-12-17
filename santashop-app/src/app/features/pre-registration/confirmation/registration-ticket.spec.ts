import { type Registration } from '@santashop/models';
import { signal } from '@angular/core';
import { AlertController, LoadingController, ModalController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';
import {
	AppointmentSlots, AnalyticsWrapper, StorageWrapper,
	AppStateService,
	ErrorHandlerService,
} from '@santashop/core';
import { BehaviorSubject, of } from 'rxjs';
import { PreRegistrationService } from '../../../core/services/pre-registration.service';

import { RegistrationTicket } from './registration-ticket';

describe('RegistrationTicket', () => {
	let ticket: RegistrationTicket;

	const allowChange = signal(true);
	const allowCancel = signal(true);
	const change = vi.fn();
	const cancel = vi.fn();
	const errors = vi.fn();
	const loader = { present: vi.fn(), dismiss: vi.fn() };
	const dialog = { present: vi.fn(), onDidDismiss: vi.fn() };
	const alerts = { create: vi.fn() };
	const modals = { create: vi.fn() };
	const nextSlot = {
		id: 'slot-B',
		dateTime: new Date('2026-12-12T18:00:00Z'),
	};
	let identity: string;
	const original = {
		id: 'slot-1',
		dateTime: new Date('2026-12-20T10:00:00'),
		enabled: true,
	};
	const registration = new BehaviorSubject<Registration | undefined>(undefined);
	const showTicket = (hasCheckedIn: boolean | undefined, dateTimeSlot = original): void =>
		registration.next(hasCheckedIn === undefined ? undefined : {
			uid: identity, qrCodeStoragePath: 'ticket', hasCheckedIn, dateTimeSlot,
		});
	beforeEach(() => {
		vi.resetAllMocks();
		identity = 'account-A';
		allowChange.set(true);
		allowCancel.set(true);
		loader.dismiss.mockResolvedValue(true);
		dialog.onDidDismiss.mockResolvedValue({
			role: 'confirm',
			data: nextSlot,
		});
		alerts.create.mockResolvedValue(dialog);
		modals.create.mockResolvedValue(dialog);
		showTicket(false);
		TestBed.configureTestingModule({
			providers: [
				RegistrationTicket,
				{ provide: StorageWrapper, useValue: { getDownloadUrl: async (): Promise<string> => 'ticket' } },
				{
					provide: PreRegistrationService,
					useValue: {
						userRegistration$: registration,
						get currentIdentityKey(): string {
							return identity;
						},
						undoRegistration: cancel,
						changeRegistrationDateTime: change,
					},
				},
				{
					provide: AppointmentSlots,
					useValue: { availableSlots$: of([]) },
				},
				{
					provide: AppStateService,
					useValue: {
						allowChangeRegistration: allowChange,
						allowCancelRegistration: allowCancel,
					},
				},
				{
					provide: ErrorHandlerService,
					useValue: { handleError: errors },
				},
				{ provide: ModalController, useValue: modals },
				{
					provide: LoadingController,
					useValue: { create: vi.fn().mockResolvedValue(loader) },
				},
				{ provide: AlertController, useValue: alerts },

				{ provide: Router, useValue: { navigate: vi.fn() } },
				provideTranslateService(),
			],
		});
		const translate = TestBed.inject(TranslateService);
		translate.setTranslation('en', en);
		translate.setTranslation('es', es);
		translate.use('en');
		ticket = TestBed.inject(RegistrationTicket);
		const analytics = TestBed.inject(AnalyticsWrapper);
		vi.spyOn(analytics, 'logEvent');
		vi.spyOn(analytics, 'logEventWithParams');
	});

	it.each([
		['en', en],
		['es', es],
	] as const)(
		'encodes both address lines as a single map destination in %s',
		(lang, catalog) => {
			TestBed.inject(TranslateService).use(lang);
			expect(decodeURIComponent(ticket.encodedEventAddress())).toBe(
				[
					catalog.EVENT_INFO.EVENT_ADDRESS1,
					catalog.EVENT_INFO.EVENT_ADDRESS2,
				].join(', '),
			);
		},
	);

	it('only offers the enabled ticket actions before check-in is confirmed', () => {
		fc.assert(
			fc.property(fc.boolean(), fc.boolean(), (reschedule, undo) => {
				allowChange.set(reschedule);
				allowCancel.set(undo);
				for (const checkedIn of [undefined, true, false]) {
					showTicket(checkedIn);
					expect(ticket.allowChangeRegistration()).toBe(
						reschedule && checkedIn === false,
					);
					expect(ticket.allowCancelRegistration()).toBe(
						undo && checkedIn === false,
					);
				}
			}),
			{
				seed: 20261213,
				numRuns: 10,
				examples: [
					[true, true],
					[true, false],
					[false, true],
				],
			},
		);
	});

	it('navigates only after successful cancellation and reuses the same request after uncertain responses', async () => {
		const failure = new Error('Lost response');
		const { logEvent: events, logEventWithParams: outcomes } =
			TestBed.inject(AnalyticsWrapper);
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);

		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 0, max: 4 }),
				async (failures) => {
					vi.clearAllMocks();
					for (let i = 0; i < failures; i++) {
						cancel.mockRejectedValueOnce(failure);
						await Promise.all([
							ticket.undoRegistration(),
							ticket.undoRegistration(),
						]);
						expect(cancel).toHaveBeenCalledTimes(i + 1);
						expect(errors).toHaveBeenCalledWith(failure);
						expect(events).not.toHaveBeenCalledWith(
							'cancel_registration',
						);
						expect(outcomes).toHaveBeenCalledWith(
							'workflow_action',
							{
								operation: 'registration_cancel',
								outcome: 'failed',
								error_code: 'unknown',
							},
						);
						expect(navigate).not.toHaveBeenCalled();
					}
					await ticket.undoRegistration();
					expect(errors).toHaveBeenCalledTimes(failures);
					expect(navigate).toHaveBeenCalledExactlyOnceWith([
						'/pre-registration/overview',
					]);
					expect(loader.dismiss).toHaveBeenCalledTimes(failures + 1);
					expect(events).toHaveBeenCalledWith('cancel_registration');
					expect(outcomes).toHaveBeenCalledWith('workflow_action', {
						operation: 'registration_cancel',
						outcome: 'succeeded',
					});
					expect(cancel.mock.calls[0]).toEqual([
						expect.any(String),
						false,
					]);
					for (const retry of cancel.mock.calls.slice(1))
						expect(retry).toEqual([cancel.mock.calls[0][0], true]);
				},
			),
			{ seed: 20261213, numRuns: 8, examples: [[0], [1], [3]] },
		);
	});
	it('leaves the original ticket intact when either dialog is dismissed without confirming', async () => {
		dialog.onDidDismiss.mockResolvedValue({ role: 'cancel' });
		await ticket.undoRegistration();
		await ticket.changeRegistration();
		expect(alerts.create).toHaveBeenCalledOnce();
		expect(modals.create).toHaveBeenCalledOnce();
		expect(cancel).not.toHaveBeenCalled();
		expect(change).not.toHaveBeenCalled();
		expect(loader.present).not.toHaveBeenCalled();
	});

	it('explains a late check-in instead of reopening the appointment picker', async () => {
		showTicket(true);
		await ticket.changeRegistration();
		expect(alerts.create).toHaveBeenCalledWith(expect.objectContaining({
			message: en.CONFIRMATION.CANNOT_CHANGE_AFTER_CHECKIN,
		}));
		expect(modals.create).not.toHaveBeenCalled();
		expect(change).not.toHaveBeenCalled();
	});

	it('changes the appointment only after confirmation and reports success', async () => {
		const analytics = TestBed.inject(AnalyticsWrapper);
		dialog.onDidDismiss.mockResolvedValueOnce({ role: 'cancel' });
		await ticket.changeRegistration();
		expect(modals.create).toHaveBeenCalledOnce();
		expect(alerts.create).not.toHaveBeenCalled();
		expect(change).not.toHaveBeenCalled();
		expect(cancel).not.toHaveBeenCalled();
		await ticket.changeRegistration();
		expect(change).toHaveBeenCalledExactlyOnceWith(
			nextSlot,
			expect.any(String),
		);
		expect(loader.dismiss).toHaveBeenCalledOnce();
		expect(analytics.logEvent).toHaveBeenCalledWith(
			'change_registration_datetime',
		);
		expect(analytics.logEventWithParams).toHaveBeenCalledWith(
			'workflow_action',
			{ operation: 'appointment_change', outcome: 'succeeded' },
		);
	});

	it.each(['dialog', 'loader'])(
		'never mutates another account when identity changes during the %s',
		async (stage) => {
			const switchAccount = (): void => {
				identity = 'account-B';
			};
			if (stage === 'loader')
				loader.present.mockImplementation(switchAccount);
			else
				dialog.onDidDismiss.mockImplementation(() => {
					switchAccount();
					return { role: 'confirm', data: nextSlot };
				});
			await ticket.undoRegistration();
			expect(cancel).not.toHaveBeenCalled();
			identity = 'account-A';
			await ticket.changeRegistration();
			expect(change).not.toHaveBeenCalled();
		},
	);

	it.each(['permission', 'check-in', 'appointment'] as const)(
		'discards a stale ticket confirmation after the %s changes',
		async (reason) => {
			const initial = original;
			const invalidate = (): void => {
				if (reason === 'check-in') showTicket(true);
				if (reason === 'permission') {
					allowChange.set(false);
					allowCancel.set(false);
				}
				if (reason === 'appointment') showTicket(false, { ...initial, id: 'another-booking' });
			};
			dialog.onDidDismiss.mockImplementation(() => {
				invalidate();
				return { role: 'confirm', data: nextSlot };
			});
			await ticket.undoRegistration();
			expect(cancel).not.toHaveBeenCalled();

			showTicket(false);
			allowChange.set(true);
			showTicket(false, initial);
			await ticket.changeRegistration();
			expect(modals.create).toHaveBeenCalledOnce();
			expect(change).not.toHaveBeenCalled();
			showTicket(false, initial);
		},
	);

	it('checks the current ticket again when a loading overlay opens', async () => {
		loader.present.mockImplementation(() => showTicket(true));
		await ticket.undoRegistration();
		expect(cancel).not.toHaveBeenCalled();
		showTicket(false);
		await ticket.changeRegistration();
		expect(change).not.toHaveBeenCalled();
	});

	it('does not show a previous account’s failed change after sign-out', async () => {
		change.mockImplementation(() => {
			identity = 'account-B';
			throw new Error('Request failed');
		});
		await ticket.changeRegistration();
		expect(change).toHaveBeenCalledOnce();
		expect(errors).not.toHaveBeenCalled();
	});

	it('keeps an uncertain appointment ID until the selection or session changes', async () => {
		change.mockRejectedValue(new Error('Lost response'));
		const request = async (data: typeof nextSlot): Promise<string> => {
			change.mockClear();
			dialog.onDidDismiss.mockResolvedValueOnce({
				role: 'confirm',
				data,
			});
			await ticket.changeRegistration();
			expect(change).toHaveBeenCalledExactlyOnceWith(
				data,
				expect.any(String),
			);
			return change.mock.calls[0][1];
		};
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 48 }),
				fc.uuid(),
				async (hours, id) => {
					const first = await request(nextSlot);
					showTicket(false, {
						enabled: true,
						id: 'slot-C',
						dateTime: new Date('2026-12-13T18:00:00Z'),
					});
					expect(await request(nextSlot)).toBe(first);
					const other = { ...nextSlot, id };
					const second = await request(other);
					expect(second).not.toBe(first);
					const moved = {
						id,
						dateTime: new Date(
							nextSlot.dateTime.getTime() + hours * 3600000,
						),
					};
					const third = await request(moved);
					expect(third).not.toBe(second);
					identity = 'session-' + id;
					expect(await request(moved)).not.toBe(third);
				},
			),
			{ seed: 20261213, numRuns: 8 },
		);
	});
});
