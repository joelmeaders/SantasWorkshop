import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppStateService, AuthService } from '@santashop/core/customer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../test-helpers/vitest';
import { ShopperAccessService } from '../../core/services/shopper-access.service';
import { CustomerLanguageService } from '../../core/services/customer-language.service';
import { NoticeAccount } from './notice-account';

describe('NoticeAccount', () => {
	const messageDoc = signal({
		messageEn: 'Registration is paused.',
		messageEs: 'El registro está en pausa.',
	});
	const language = signal('en');
	const currentUser = signal<{ uid: string } | null>(null);
	const verify = vi.fn();
	const login = vi.fn();
	const logout = vi.fn();
	const resetPassword = vi.fn();

	beforeEach(() => {
		language.set('en');
		currentUser.set(null);
		vi.clearAllMocks();
		messageDoc.set({
			messageEn: 'Registration is paused.',
			messageEs: 'El registro está en pausa.',
		});
		TestBed.configureTestingModule({
			providers: [
				NoticeAccount,
				{
					provide: AuthService,
					useValue: { currentUser, login, logout, resetPassword },
				},
				{ provide: ShopperAccessService, useValue: { verify } },
				{ provide: CustomerLanguageService, useValue: { language } },
				{ provide: AppStateService, useValue: { messageDoc, waitingListSettings: signal({ joiningEnabled: false, emailSendingEnabled: false }) } },
			],
		});
	});

	it.each(['first', 'replacement'])('limits a failed access check to the initiating account when %s is active', async (uid) => {
		const account = TestBed.inject(NoticeAccount);
		const access = deferred<boolean>();
		verify.mockReturnValueOnce(access.promise);
		login.mockResolvedValueOnce({ user: { uid: 'first' } });
		account.signInForm.setValue({ emailAddress: 'parent@example.com', password: crypto.randomUUID().slice(0, 12) });
		currentUser.set({ uid: 'first' });
		const pending = account.signIn();
		await vi.waitFor(() => expect(verify).toHaveBeenCalledWith('first'));
		currentUser.set({ uid });
		access.reject(new Error('Verification unavailable'));
		await pending;
		if (uid === 'first') expect(logout).toHaveBeenCalledExactlyOnceWith(false);
		else expect(logout).not.toHaveBeenCalled();
	});

	it('sends one reset for a valid address and blocks overlapping sign-ins until it finishes', async () => {
		const account = TestBed.inject(NoticeAccount);
		const request = deferred<void>();
		resetPassword.mockReturnValueOnce(request.promise);
		await account.resetPassword();
		await account.signIn();
		expect(resetPassword).not.toHaveBeenCalled();
		expect(login).not.toHaveBeenCalled();

		const emailAddress = 'parent@example.com';
		account.signInForm.setValue({ emailAddress, password: crypto.randomUUID().slice(0, 12) });
		const pending = account.resetPassword();
		await account.signIn();
		await account.resetPassword();
		expect(resetPassword).toHaveBeenCalledExactlyOnceWith(emailAddress);
		expect(login).not.toHaveBeenCalled();

		account.signInForm.controls.emailAddress.setValue('other@example.com');
		request.resolve();
		await pending;
		await account.resetPassword();
		expect(resetPassword).toHaveBeenLastCalledWith('other@example.com');
	});

	it('does not verify or sign out another account if sign-in returns no user', async () => {
		const account = TestBed.inject(NoticeAccount);
		account.signInForm.setValue({ emailAddress: 'parent@example.com', password: crypto.randomUUID().slice(0, 12) });
		login.mockResolvedValueOnce(null);
		await account.signIn();
		expect(login).toHaveBeenCalledOnce();
		expect(verify).not.toHaveBeenCalled();
		expect(logout).not.toHaveBeenCalled();
	});

	it('uses the active language for the live operational message', async () => {
		const account = TestBed.inject(NoticeAccount);

		expect(account.message()).toBe('Registration is paused.');
		language.set('es');
		expect(account.message()).toBe('El registro está en pausa.');
		messageDoc.set({
			messageEn: 'Registration is paused.',
			messageEs: 'El registro está en pausa.',
		});
		expect(account.message()).toBe('El registro está en pausa.');
	});

	it('suppresses an empty message', async () => {
		messageDoc.set({ messageEn: '', messageEs: '' });
		const account = TestBed.inject(NoticeAccount);

		expect(account.message()).toBeNull();
	});
});
