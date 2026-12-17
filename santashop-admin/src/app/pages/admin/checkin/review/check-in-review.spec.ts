import { signal } from '@angular/core';
import { AlertController, ModalController } from '@santashop/core/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AppointmentSlots, AppStateService, AuthService, StaffAccess } from '@santashop/core/admin/firestore';
import type { Registration } from '@santashop/models';
import { provideCallables } from '../../../../../test-helpers';
import { StaffSession } from '../../../../shared/services/staff-session';
import { CheckInService } from '../../../../shared/services/check-in.service';
import { LookupService } from '../../../../shared/services/lookup.service';
import { CheckInReview } from './check-in-review';

describe('CheckInReview', () => {
	const child = {
		id: 1,
		firstName: 'Ava',
		lastName: 'Family',
		dateOfBirth: new Date(2018, 2, 4),
		enabled: true,
	};
	const registration: Registration = {
		uid: 'customer-1',
		qrcode: 'ABCDEFGH',
		qrCodeStoragePath: 'qr/1',
		emailAddress: 'family@example.test',
		children: [child],
		dateTimeSlot: {
			id: 'slot-1',
			dateTime: new Date('2026-12-10T10:00:00Z'),
		},
	};
	const checkinEnabled = signal(true);
	const isAdmin = signal(true),
		allowCancelRegistration = signal(true);
	const navigate = vi.fn(),
		checkIn = vi.fn(),
		lookup = vi.fn(),
		cancel = vi.fn(),
		move = vi.fn();
	const decision = vi.fn(),
		selection = vi.fn();
	const alert = vi
		.fn()
		.mockResolvedValue({ present: vi.fn(), onDidDismiss: decision });
	const modal = vi
		.fn()
		.mockResolvedValue({ present: vi.fn(), onDidDismiss: selection });
	let params: Subject<{ qrcode: string }>;
	let review: CheckInReview, context: StaffSession;
	beforeEach(() => {
		vi.clearAllMocks();
		params = new Subject();
		checkinEnabled.set(true);
		isAdmin.set(true);
		allowCancelRegistration.set(true);
		decision.mockResolvedValue({ role: 'cancel' });
		selection.mockResolvedValue({});
		TestBed.configureTestingModule({
			providers: [
				CheckInReview,
				provideCallables({
					undoRegistration: cancel,
					changeRegistrationDateTime: move,
				}),
				StaffSession,
				{ provide: AuthService, useValue: { uid$: of('staff-1') } },
				{
					provide: StaffAccess, useValue: { isAdmin },
				},
				{
					provide: AppStateService,
					useValue: {
						checkinEnabled,
						allowCancelRegistration,
					},
				},
				{
					provide: ActivatedRoute,
					useValue: { params },
				},
				{ provide: Router, useValue: { navigate } },
				{
					provide: LookupService,
					useValue: { getRegistrationByQrCode$: lookup },
				},
				{ provide: CheckInService, useValue: { checkIn } },
				{
					provide: AppointmentSlots,
					useValue: { availableSlots$: of([]) },
				},
				{ provide: AlertController, useValue: { create: alert } },
				{ provide: ModalController, useValue: { create: modal } },
			],
		});
		context = TestBed.inject(StaffSession);
		context.setRegistration(registration, 'manual');
		review = TestBed.inject(CheckInReview);
	});

	it('cannot confirm while disabled or create two check-ins while a request is pending', async () => {
		checkinEnabled.set(false);
		await review.checkIn();
		expect(checkIn).not.toHaveBeenCalled();
		checkinEnabled.set(true);
		const response = deferred<number>();
		checkIn.mockReturnValueOnce(response.promise);
		const saving = review.checkIn();
		const duplicate = review.checkIn();
		review.setChildren([]);
		response.resolve(1);
		await Promise.all([saving, duplicate]);
		expect(checkIn).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledOnce();
		expect(review.registration()?.children).toEqual([child]);
	});

	it.each(['success', 'error', 'blocked'])('leaves a new scan untouched after a late check-in %s', async (result) => {
		const response = deferred<number>();
		checkIn.mockReturnValueOnce(response.promise);
		const pending = review.checkIn();
		review.ngOnDestroy();
		const next = { ...registration, uid: 'new', qrcode: 'NEWCODE1' };
		context.setRegistration(next, 'manual');
		if (result === 'success') response.resolve(3);
		else response.reject(result === 'error' ? new Error('Offline') : {
			details: { disposition: 'duplicate-risk', registration, attempt: { inputMethod: 'manual' } },
		});
		await pending;
		expect(review.registration()).toEqual(next);
		expect(context.checkin()).toBeUndefined();
		expect(context.blockedScan()).toBeUndefined();
		expect(navigate).not.toHaveBeenCalled();
		expect(alert).not.toHaveBeenCalled();
	});

	it('keeps a completed cancellation from navigating away from a new family', async () => {
		const response = deferred();
		decision.mockResolvedValueOnce({ role: 'confirm' });
		cancel.mockReturnValueOnce(response.promise);
		const pending = review.cancelReservation();
		await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
		context.setRegistration({ ...registration, uid: 'new' });
		response.resolve();
		await pending;
		expect(navigate).not.toHaveBeenCalled();
	});

	it('revokes reservation changes immediately and only cancels a confirmed, identified registration', async () => {
		isAdmin.set(false);
		await review.cancelReservation();
		await review.editDateTime();
		expect(modal).not.toHaveBeenCalled();
		isAdmin.set(true);
		allowCancelRegistration.set(false);
		await review.cancelReservation();
		expect(alert).not.toHaveBeenCalled();
		allowCancelRegistration.set(true);
		await review.cancelReservation();
		expect(cancel).not.toHaveBeenCalled();
		decision.mockResolvedValue({ role: 'confirm' });
		await review.cancelReservation();
		expect(cancel).toHaveBeenCalledExactlyOnceWith({
			uid: registration.uid,
			mutationId: expect.any(String),
		});
		expect(navigate).toHaveBeenCalledWith(['admin/landing']);
	});

	it('drops stale edits and cannot check in a departed shopper while resolving another code', async () => {
		review.setChildren([{ ...child, id: 2, firstName: 'Nora' }]);
		expect(review.registration()?.children).toEqual([
			{ ...child, id: 2, firstName: 'Nora' },
		]);
		expect(review.wasEdited).toBe(true);
		review.ngOnDestroy();
		review.setChildren([child]);
		await review.checkIn();
		expect(review.registration()).toBeUndefined();
		expect(checkIn).not.toHaveBeenCalled();
		const next = { ...registration, uid: 'other', qrcode: 'NEXTCODE' };
		lookup.mockReturnValue(of(next));
		review = TestBed.runInInjectionContext(() => new CheckInReview());
		params.next({ qrcode: 'NEXTCODE' });
		expect(lookup).toHaveBeenCalledWith(next.qrcode);
		expect(review.registration()).toEqual(next);
		expect(review.wasEdited).toBe(false);
	});

	it('offers search recovery after a missing registration', async () => {
		review.ngOnDestroy();
		lookup.mockReturnValue(throwError(() => new Error('Missing')));
		decision.mockResolvedValue({ role: 'search' });
		review = TestBed.runInInjectionContext(() => new CheckInReview());
		params.next({ qrcode: 'NEXTCODE' });
		await vi.waitFor(() =>
			expect(navigate).toHaveBeenCalledWith(['admin/search']),
		);
		expect(review.registration()).toBeUndefined();
	});

	it('only applies acknowledged slot changes, distinguishing dismissal from explicit removal', async () => {
		const slot = {
			id: 'slot-2',
			dateTime: new Date('2026-12-11T11:00:00Z'),
		};
		await review.editDateTime();
		selection.mockResolvedValueOnce({ data: { dateTime: slot.dateTime } });
		await review.editDateTime();
		expect(move).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'Appointment ID is required.' }),
		);
		selection.mockResolvedValue({ data: slot });
		move.mockRejectedValueOnce(new Error('Slot unavailable'));
		await review.editDateTime();
		expect(alert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error changing date/time',
				message: 'Slot unavailable',
			}),
		);
		expect(review.registration()).toEqual(registration);
		expect(review.wasEdited).toBe(false);
		await review.editDateTime();
		expect(move).toHaveBeenLastCalledWith({
			mutationId: expect.any(String),
			slotId: slot.id,
			reviewedDateTime: slot.dateTime.toISOString(),
			registrationUid: registration.uid,
		});
		expect(review.registration()?.dateTimeSlot).toEqual(slot);
		expect(review.wasEdited).toBe(true);
		selection.mockResolvedValue({ data: null });
		await review.editDateTime();
		expect(review.registration()?.dateTimeSlot).toBeUndefined();
		expect(move).toHaveBeenCalledTimes(2);
	});

	it('keeps the current appointment when the chosen time changes after modal confirmation', async () => {
		const slot = { id: 'slot-2', dateTime: new Date('2026-12-11T11:00:00Z') };
		selection.mockResolvedValueOnce({ data: slot });
		move.mockRejectedValueOnce({ details: { reason: 'appointment-review-required' } });
		await review.editDateTime();
		expect(review.registration()).toEqual(registration);
		expect(review.wasEdited).toBe(false);
		expect(alert).toHaveBeenCalledWith(expect.objectContaining({
			message: 'That appointment is no longer available. Please choose another time.',
		}));
	});

	it('keeps a manual scan attached to the edited family and appointment', async () => {
		const updated = { ...child, firstName: 'Nora' };
		const slot = { id: 'slot-2', dateTime: new Date('2026-12-11T11:00:00Z') };
		review.setChildren([updated]);
		selection.mockResolvedValue({ data: slot });
		await review.editDateTime();
		checkIn.mockResolvedValueOnce(2);
		await review.checkIn();
		expect(checkIn).toHaveBeenCalledWith(
			{ ...registration, children: [updated], dateTimeSlot: slot }, true, 'manual',
		);
	});

	it('ignores a departed lookup and accepts a new lookup after a prior failure', async () => {
		const late = new Subject<Registration>();
		lookup.mockReturnValueOnce(late).mockReturnValueOnce(throwError(() => new Error('Unavailable')))
			.mockReturnValueOnce(of(registration));
		params.next({ qrcode: 'FIRST' });
		params.next({ qrcode: 'SECOND' });
		late.next(registration);
		expect(review.registration()).toBeUndefined();
		expect(late.observed).toBe(false);
		await vi.waitFor(() => expect(decision).toHaveBeenCalled());
		params.next({ qrcode: 'THIRD' });
		expect(review.registration()).toEqual(registration);
	});

	it('requires explicit confirmation and current permission when the alert closes', async () => {
		decision.mockResolvedValueOnce({ role: 'backdrop' });
		await review.cancelReservation();
		decision.mockImplementationOnce(async () => {
			allowCancelRegistration.set(false);
			return { role: 'confirm' };
		});
		await review.cancelReservation();
		expect(cancel).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
	});

	it('preserves the input method and passes the coupon count to confirmation', async () => {
		checkIn.mockResolvedValueOnce(4);
		await review.checkIn();
		expect(checkIn).toHaveBeenCalledWith(registration, false, 'manual');
		expect(context.checkin()).toEqual({
			count: 4,
			code: registration.qrcode,
		});
		expect(navigate).toHaveBeenCalledWith(['/admin/checkin/confirmation']);
	});

	it.each(['duplicate-accidental', 'duplicate-risk', 'cancelled'])(
		'retains the scanned code for a %s block',
		async (disposition) => {
			const details = {
				disposition,
				registration,
				attempt: { inputMethod: 'manual' },
			};
			checkIn.mockRejectedValueOnce({ details });
			await review.checkIn();
			expect(context.blockedScan()).toEqual({
				...details,
				scannedCode: registration.qrcode,
			});
			expect(navigate).toHaveBeenCalledWith([
				'/admin/checkin/duplicate',
				registration.uid,
			]);
		},
	);

	it('clears the current registration on ordinary check-in errors', async () => {
		checkIn.mockRejectedValueOnce(new Error('Network unavailable'));
		await review.checkIn();
		expect(alert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error checking in',
				message: 'Network unavailable',
				buttons: ['OK'],
			}),
		);
		expect(review.registration()).toBeUndefined();
		expect(navigate).toHaveBeenCalledWith(['/admin/checkin/scan']);
	});
});
