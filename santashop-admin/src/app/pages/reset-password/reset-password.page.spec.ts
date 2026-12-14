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
		expect(page.email.touched).toBe(true);
		page.email.setValue('not-an-email');
		await page.requestReset();
		expect(resetPassword).not.toHaveBeenCalled();
	});
	it('trims the email before requesting a reset', async () => {
		page.email.setValue(' staff@example.test ');
		await page.requestReset();
		expect(page.accepted()).toBe(true);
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
		page.email.setValue('staff@example.test');
		const first = page.requestReset();
		await page.requestReset();
		expect(resetPassword).toHaveBeenCalledOnce();
		expect(page.pending()).toBe(true);
		resolve();
		await first;
		await page.requestReset();
		expect(resetPassword).toHaveBeenCalledOnce();
		expect(page.pending()).toBe(false);
	});
	it('keeps failed requests retryable until accepted', async () => {
		resetPassword.mockRejectedValueOnce(
			new Error('account missing: private@example.test'),
		);
		page.email.setValue('staff@example.test');
		await page.requestReset();

		expect(page.failed()).toBe(true);
		expect(page.pending()).toBe(false);
		expect(page.accepted()).toBe(false);
		await page.requestReset();
		expect(page.failed()).toBe(false);
		expect(page.accepted()).toBe(true);
	});
	it('allows correcting an email after an accepted request', async () => {
		page.email.setValue('first@example.test');
		await page.requestReset();
		page.changeEmail();

		expect(page.accepted()).toBe(false);
		expect(page.email.value).toBe('');
		page.email.setValue('second@example.test');
		await page.requestReset();
		expect(resetPassword).toHaveBeenLastCalledWith('second@example.test');
	});
});
