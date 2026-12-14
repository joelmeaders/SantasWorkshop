import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import { AppStateService, AuthService } from '@santashop/core/admin/firestore';
import type { Registration } from '@santashop/models';
import { provideCallables } from '../../../../../test-helpers';
import { CheckInContextService } from '../../../../shared/services/check-in-context.service';
import { CheckInService } from '../../../../shared/services/check-in.service';
import { LookupService } from '../../../../shared/services/lookup.service';
import { DateTimeModalService } from '../../../../shared/components/date-time-modal/date-time-modal.service';
import { ReviewPage } from './review.page';

describe('ReviewPage', () => {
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
	const isAdmin$ = new BehaviorSubject(true),
		allowCancelRegistration$ = new BehaviorSubject(true);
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
	let page: ReviewPage, context: CheckInContextService;
	beforeEach(() => {
		vi.clearAllMocks();
		isAdmin$.next(true);
		allowCancelRegistration$.next(true);
		decision.mockResolvedValue({ role: 'cancel' });
		selection.mockResolvedValue({});
		TestBed.configureTestingModule({
			providers: [
				ReviewPage,
				provideCallables({
					undoRegistration: cancel,
					changeRegistrationDateTime: move,
				}),
				{
					provide: AuthService,
					useValue: { isAdmin$, currentUser$: of({ uid: 'staff' }) },
				},
				{
					provide: AppStateService,
					useValue: {
						checkinEnabled$: of(true),
						allowCancelRegistration$,
					},
				},
				{
					provide: ActivatedRoute,
					useValue: { snapshot: { params: { qrcode: 'NEXTCODE' } } },
				},
				{ provide: Router, useValue: { navigate } },
				{
					provide: LookupService,
					useValue: { getRegistrationByQrCode$: lookup },
				},
				{ provide: CheckInService, useValue: { checkIn } },
				{
					provide: DateTimeModalService,
					useValue: { availableSlots$: of([]) },
				},
				{ provide: AlertController, useValue: { create: alert } },
				{ provide: ModalController, useValue: { create: modal } },
			],
		});
		context = TestBed.inject(CheckInContextService);
		context.setRegistration(registration, 'manual');
		page = TestBed.inject(ReviewPage);
	});

	it('revokes reservation changes immediately and only cancels a confirmed, identified registration', async () => {
		isAdmin$.next(false);
		await page.cancelReservation();
		await page.editDateTime();
		expect(modal).not.toHaveBeenCalled();
		isAdmin$.next(true);
		allowCancelRegistration$.next(false);
		await page.cancelReservation();
		expect(alert).not.toHaveBeenCalled();
		allowCancelRegistration$.next(true);
		await page.cancelReservation();
		expect(cancel).not.toHaveBeenCalled();
		decision.mockResolvedValue({ role: 'confirm' });
		await page.cancelReservation();
		expect(cancel).toHaveBeenCalledExactlyOnceWith({
			uid: registration.uid,
			mutationId: expect.any(String),
		});
		expect(navigate).toHaveBeenCalledWith(['admin/landing']);
	});

	it('drops stale edits and cannot check in a departed shopper while resolving another code', async () => {
		await page.removeChild(1);
		await page.addChild({ ...child, id: 2, firstName: 'Noah' });
		await page.editChild({ ...child, id: 2, firstName: 'Nora' });
		expect(page.registration()?.children).toEqual([
			{ ...child, id: 2, firstName: 'Nora' },
		]);
		expect(page.wasEdited).toBe(true);
		page.ionViewWillLeave();
		await page.addChild(child);
		await page.editChild(child);
		await page.removeChild(1);
		await page.checkIn();
		expect(page.registration()).toBeUndefined();
		expect(checkIn).not.toHaveBeenCalled();
		const next = { ...registration, uid: 'other', qrcode: 'NEXTCODE' };
		lookup.mockReturnValue(of(next));
		await page.ionViewDidEnter();
		expect(lookup).toHaveBeenCalledWith(next.qrcode);
		expect(page.registration()).toEqual(next);
		expect(page.wasEdited).toBe(false);
	});

	it('offers search recovery after a missing registration', async () => {
		page.ionViewWillLeave();
		lookup.mockReturnValue(throwError(() => new Error('Missing')));
		decision.mockResolvedValue({ role: 'search' });
		await page.ionViewDidEnter();
		await vi.waitFor(() =>
			expect(navigate).toHaveBeenCalledWith(['admin/search']),
		);
		expect(page.registration()).toBeUndefined();
	});

	it('only applies acknowledged slot changes, distinguishing dismissal from explicit removal', async () => {
		const slot = {
			id: 'slot-2',
			dateTime: new Date('2026-12-11T11:00:00Z'),
		};
		await page.editDateTime();
		selection.mockResolvedValueOnce({ data: { dateTime: slot.dateTime } });
		await page.editDateTime();
		expect(move).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'Appointment ID is required.' }),
		);
		selection.mockResolvedValue({ data: slot });
		move.mockRejectedValueOnce(new Error('Slot unavailable'));
		await page.editDateTime();
		expect(alert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error changing date/time',
				message: 'Slot unavailable',
			}),
		);
		expect(page.registration()).toEqual(registration);
		expect(page.wasEdited).toBe(false);
		await page.editDateTime();
		expect(move).toHaveBeenLastCalledWith({
			mutationId: expect.any(String),
			slotId: slot.id,
			registrationUid: registration.uid,
		});
		expect(page.registration()?.dateTimeSlot).toEqual(slot);
		expect(page.wasEdited).toBe(true);
		selection.mockResolvedValue({ data: null });
		await page.editDateTime();
		expect(page.registration()?.dateTimeSlot).toBeUndefined();
		expect(move).toHaveBeenCalledTimes(2);
	});

	it('keeps a manual scan attached to the edited family and appointment', async () => {
		const updated = { ...child, firstName: 'Nora' };
		const slot = { id: 'slot-2', dateTime: new Date('2026-12-11T11:00:00Z') };
		await page.editChild(updated);
		selection.mockResolvedValue({ data: slot });
		await page.editDateTime();
		checkIn.mockResolvedValueOnce(2);
		await page.checkIn();
		expect(checkIn).toHaveBeenCalledWith(
			{ ...registration, children: [updated], dateTimeSlot: slot }, true, 'manual',
		);
	});

	it('ignores a departed lookup and accepts a new lookup after a prior failure', async () => {
		const late = new Subject<Registration>();
		lookup.mockReturnValueOnce(late).mockReturnValueOnce(throwError(() => new Error('Unavailable')))
			.mockReturnValueOnce(of(registration));
		page.ionViewDidEnter();
		page.ionViewWillLeave();
		late.next(registration);
		expect(page.registration()).toBeUndefined();
		page.ionViewDidEnter();
		await vi.waitFor(() => expect(decision).toHaveBeenCalled());
		page.ionViewWillLeave();
		page.ionViewDidEnter();
		expect(page.registration()).toEqual(registration);
	});

	it('requires explicit confirmation and current permission when the alert closes', async () => {
		decision.mockResolvedValueOnce({ role: 'backdrop' });
		await page.cancelReservation();
		decision.mockImplementationOnce(async () => {
			allowCancelRegistration$.next(false);
			return { role: 'confirm' };
		});
		await page.cancelReservation();
		expect(cancel).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
	});

	it('preserves the input method and passes the coupon count to confirmation', async () => {
		checkIn.mockResolvedValueOnce(4);
		await page.checkIn();
		expect(checkIn).toHaveBeenCalledWith(registration, false, 'manual');
		expect(await firstValueFrom(context.checkin$)).toEqual({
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
			await page.checkIn();
			expect(await firstValueFrom(context.blockedScan$)).toEqual({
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
		await page.checkIn();
		expect(alert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error checking in',
				message: 'Network unavailable',
				buttons: ['OK'],
			}),
		);
		expect(page.registration()).toBeUndefined();
		expect(navigate).toHaveBeenCalledWith(['/admin/checkin/scan']);
	});
});
