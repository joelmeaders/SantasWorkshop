import { TestBed } from '@angular/core/testing';
import { AuthService } from '@santashop/core/admin';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResetPasswordPage } from './reset-password.page';

describe('ResetPasswordPage', () => {
	let page: ResetPasswordPage;
	const resetPassword = vi.fn();
	beforeEach(() => {
		resetPassword.mockReset().mockResolvedValue(undefined);
		TestBed.configureTestingModule({
			providers: [
				ResetPasswordPage,
				{ provide: AuthService, useValue: { resetPassword } },
			],
		});
		page = TestBed.inject(ResetPasswordPage);
	});
	it('rejects empty and malformed email on submission', async () => {
		await page.requestReset();
		expect(resetPassword).not.toHaveBeenCalled();
		expect(page.reset.email.touched).toBe(true);
		page.reset.email.setValue('not-an-email');
		await page.requestReset();
		expect(resetPassword).not.toHaveBeenCalled();
	});
	it('trims the email before requesting a reset', async () => {
		page.reset.email.setValue(' staff@example.test ');
		await page.requestReset();
		expect(page.reset.accepted()).toBe(true);
		expect(resetPassword).toHaveBeenCalledExactlyOnceWith(
			'staff@example.test',
		);
	});
	it('ignores duplicate requests while pending and after acceptance', async () => {
		let resolve!: () => void;
		resetPassword.mockReturnValue(
			new Promise<void>((r) => {
				resolve = r;
			}),
		);
		page.reset.email.setValue('staff@example.test');
		const first = page.requestReset();
		await page.requestReset();
		expect(resetPassword).toHaveBeenCalledOnce();
		expect(page.reset.pending()).toBe(true);
		resolve();
		await first;
		await page.requestReset();
		expect(resetPassword).toHaveBeenCalledOnce();
		expect(page.reset.pending()).toBe(false);
	});
	it('keeps failed requests retryable until accepted', async () => {
		resetPassword.mockRejectedValueOnce(
			new Error('account missing: private@example.test'),
		);
		page.reset.email.setValue('staff@example.test');
		await page.requestReset();

		expect(page.reset.failed()).toBe(true);
		expect(page.reset.pending()).toBe(false);
		expect(page.reset.accepted()).toBe(false);
		await page.requestReset();
		expect(page.reset.failed()).toBe(false);
		expect(page.reset.accepted()).toBe(true);
	});
	it('does not acknowledge a request for an address that has since changed', async () => {
		page.reset.email.setValue('first@example.test');
		const request = page.requestReset();
		page.reset.email.setValue('second@example.test');
		await request;
		expect(resetPassword).toHaveBeenCalledExactlyOnceWith('first@example.test');
		expect(page.reset.accepted()).toBe(false);
		await page.requestReset();
		expect(resetPassword).toHaveBeenLastCalledWith('second@example.test');
	});

	it('allows correcting an email after an accepted request', async () => {
		page.reset.email.setValue('first@example.test');
		await page.requestReset();
		page.changeEmail();

		expect(page.reset.accepted()).toBe(false);
		expect(page.reset.email.value).toBe('');
		page.reset.email.setValue('second@example.test');
		await page.requestReset();
		expect(resetPassword).toHaveBeenLastCalledWith('second@example.test');
	});
});
