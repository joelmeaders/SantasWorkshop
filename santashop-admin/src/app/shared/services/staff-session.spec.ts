import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core/admin';
import type { Registration } from '@santashop/models';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffSession } from './staff-session';

describe('Staff check-in session', () => {
	let session: StaffSession;
	let uid: BehaviorSubject<string | null>;
	const navigate = vi.fn();

	beforeEach(() => {
		uid = new BehaviorSubject<string | null>('staff-a');
		navigate.mockClear();
		TestBed.configureTestingModule({
			providers: [
				StaffSession,
				{ provide: AuthService, useValue: { uid$: uid } },
				{ provide: Router, useValue: { navigateByUrl: navigate } },
			],
		});
		session = TestBed.inject(StaffSession);
	});

	it('normalizes timestamps and shows the previous appointment without changing the source record', () => {
		const registration = {
			uid: 'customer-1',
			children: [{ id: 1, dateOfBirth: { seconds: 1_700_000_000 } }],
			previousDateTimeSlot: { id: 'slot-1', dateTime: { seconds: 1_700_010_000, nanoseconds: 5 } },
		};
		session.setRegistration(registration as unknown as Registration, 'manual');
		expect(session.registration()).toMatchObject({
			children: [{ dateOfBirth: new Date(1_700_000_000_000) }],
			dateTimeSlot: { id: 'slot-1', dateTime: new Date(1_700_010_000_000) },
		});
		expect(registration.children[0].dateOfBirth).toEqual({ seconds: 1_700_000_000 });
		expect(session.inputMethod()).toBe('manual');
	});

	it('keeps the receipt when leaving review and clears blocked attempts on reset', () => {
		session.setRegistration({ uid: 'customer-1', qrCodeStoragePath: '' });
		session.setCheckIn(3, 'QR123');
		session.resetRegistration();
		expect(session.registration()).toBeUndefined();
		expect(session.checkin()).toEqual({ count: 3, code: 'QR123' });
		session.setBlockedScan({
			disposition: 'duplicate-risk',
			registration: { uid: 'customer-1' } as never,
			attempt: { inputMethod: 'manual' } as never,
		});
		expect(session.blockedScan()?.disposition).toBe('duplicate-risk');
		expect(session.inputMethod()).toBe('manual');
		session.reset();
		expect(session.checkin()).toBeUndefined();
		expect(session.blockedScan()).toBeUndefined();
		expect(session.inputMethod()).toBe('camera');
	});

	it.each([null, 'staff-b'])('clears every protected value and rejects late results after switching to %s', next => {
		const registration = { uid: 'customer-a', qrCodeStoragePath: '' };
		session.setRegistration(registration, 'manual');
		session.setCheckIn(2, 'old-code');
		expect(session.active()).toBe(true);
		uid.next(next);
		uid.next('staff-a');
		session.setCheckIn(4, 'late-code');
		session.setRegistration(registration);
		expect(session.active()).toBe(false);
		expect(session.registration()).toBeUndefined();
		expect(session.checkin()).toBeUndefined();
		expect(navigate).toHaveBeenCalledExactlyOnceWith('/', { replaceUrl: true });

		const fresh = TestBed.runInInjectionContext(() => new StaffSession());
		expect(fresh.active()).toBe(true);
		expect(fresh.checkin()).toBeUndefined();
	});
});
