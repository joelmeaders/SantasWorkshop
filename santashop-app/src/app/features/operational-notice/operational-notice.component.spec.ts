import { TestBed } from '@angular/core/testing';
import { AppStateService, AuthService } from '@santashop/core/customer';
import { BehaviorSubject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../test-helpers/vitest';
import { ShopperAccessService } from '../../core/services/shopper-access.service';
import { CustomerLanguageService } from '../../core/services/customer-language.service';
import { OperationalNoticeComponent } from './operational-notice.component';

describe('OperationalNoticeComponent', () => {
	const messageDoc$ = new BehaviorSubject({
		messageEn: 'Registration is paused.',
		messageEs: 'El registro está en pausa.',
	});
	const language$ = new BehaviorSubject('en');
	const currentUser$ = new BehaviorSubject<{ uid: string } | null>(null);
	const verify = vi.fn();
	const login = vi.fn();
	const logout = vi.fn();
	const resetPassword = vi.fn();

	beforeEach(() => {
		language$.next('en');
		currentUser$.next(null);
		vi.clearAllMocks();
		messageDoc$.next({
			messageEn: 'Registration is paused.',
			messageEs: 'El registro está en pausa.',
		});
		TestBed.configureTestingModule({
			providers: [
				OperationalNoticeComponent,
				{
					provide: AuthService,
					useValue: { currentUser$, login, logout, resetPassword },
				},
				{ provide: ShopperAccessService, useValue: { verify } },
				{ provide: CustomerLanguageService, useValue: { language$ } },
				{ provide: AppStateService, useValue: { messageDoc$, waitingListSettings$: of({ joiningEnabled: false, emailSendingEnabled: false }) } },
			],
		});
	});

	it.each(['first', 'replacement'])('limits a failed access check to the initiating account when %s is active', async (uid) => {
		const component = TestBed.inject(OperationalNoticeComponent);
		const access = deferred<boolean>();
		verify.mockReturnValueOnce(access.promise);
		login.mockResolvedValueOnce({ user: { uid: 'first' } });
		component.signInForm.setValue({ emailAddress: 'parent@example.com', password: crypto.randomUUID().slice(0, 12) });
		currentUser$.next({ uid: 'first' });
		const pending = component.signIn();
		await vi.waitFor(() => expect(verify).toHaveBeenCalledWith('first'));
		currentUser$.next({ uid });
		access.reject(new Error('Verification unavailable'));
		await pending;
		if (uid === 'first') expect(logout).toHaveBeenCalledExactlyOnceWith(false);
		else expect(logout).not.toHaveBeenCalled();
	});

	it('sends one reset for a valid address and blocks overlapping sign-ins until it finishes', async () => {
		const component = TestBed.inject(OperationalNoticeComponent);
		const request = deferred<void>();
		resetPassword.mockReturnValueOnce(request.promise);
		await component.resetPassword();
		await component.signIn();
		expect(resetPassword).not.toHaveBeenCalled();
		expect(login).not.toHaveBeenCalled();

		const emailAddress = 'parent@example.com';
		component.signInForm.setValue({ emailAddress, password: crypto.randomUUID().slice(0, 12) });
		const pending = component.resetPassword();
		await component.signIn();
		await component.resetPassword();
		expect(resetPassword).toHaveBeenCalledExactlyOnceWith(emailAddress);
		expect(login).not.toHaveBeenCalled();

		component.signInForm.controls.emailAddress.setValue('other@example.com');
		request.resolve();
		await pending;
		await component.resetPassword();
		expect(resetPassword).toHaveBeenLastCalledWith('other@example.com');
	});

	it('does not verify or sign out another account if sign-in returns no user', async () => {
		const component = TestBed.inject(OperationalNoticeComponent);
		component.signInForm.setValue({ emailAddress: 'parent@example.com', password: crypto.randomUUID().slice(0, 12) });
		login.mockResolvedValueOnce(null);
		await component.signIn();
		expect(login).toHaveBeenCalledOnce();
		expect(verify).not.toHaveBeenCalled();
		expect(logout).not.toHaveBeenCalled();
	});

	it('selects the image for each operating mode', () => {
		const component = TestBed.inject(OperationalNoticeComponent);

		component.mode = 'maintenance';
		expect(component.image).toBe('assets/images/maintenance.png');
		component.mode = 'weather';
		expect(component.image).toBe('assets/images/bad-weather.png');
		component.mode = 'registration-closed';
		expect(component.image).toBe('assets/images/registration-closed.png');
	});

	it('uses the active language for the live operational message', async () => {
		const component = TestBed.inject(OperationalNoticeComponent);

		expect(component.message()).toBe('Registration is paused.');
		language$.next('es');
		expect(component.message()).toBe('El registro está en pausa.');
		messageDoc$.next({
			messageEn: 'Registration is paused.',
			messageEs: 'El registro está en pausa.',
		});
		expect(component.message()).toBe('El registro está en pausa.');
	});

	it('suppresses an empty message', async () => {
		messageDoc$.next({ messageEn: '', messageEs: '' });
		const component = TestBed.inject(OperationalNoticeComponent);

		expect(component.message()).toBeNull();
	});
});
