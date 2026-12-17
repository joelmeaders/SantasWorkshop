import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../../../test-helpers/vitest';
import { PasswordResetForm } from './password-reset.form';

describe('Password reset', () => {
	const resetPassword = vi.fn();
	const failed = vi.fn();
	let reset: PasswordResetForm;

	beforeEach(() => {
		resetPassword.mockReset().mockResolvedValue(undefined);
		failed.mockReset();
		reset = new PasswordResetForm(resetPassword, failed);
	});

	it('rejects empty and malformed email on submission', async () => {
		await reset.submit();
		expect(resetPassword).not.toHaveBeenCalled();
		expect(reset.email.touched).toBe(true);
		reset.email.setValue('not-an-email');
		await reset.submit();
		expect(resetPassword).not.toHaveBeenCalled();
	});
	it('trims the email before requesting a reset', async () => {
		reset.email.setValue(' staff@example.test ');
		await reset.submit();
		expect(reset.accepted()).toBe(true);
		expect(resetPassword).toHaveBeenCalledExactlyOnceWith(
			'staff@example.test',
		);
	});
	it('ignores duplicate requests while pending and after acceptance', async () => {
		const done = deferred();
		resetPassword.mockReturnValueOnce(done.promise);
		reset.email.setValue('staff@example.test');
		const first = reset.submit();
		reset.clear();
		expect(reset.email.value).toBe('staff@example.test');
		await reset.submit();
		expect(resetPassword).toHaveBeenCalledOnce();
		expect(reset.pending()).toBe(true);
		done.resolve();
		await first;
		await reset.submit();
		expect(resetPassword).toHaveBeenCalledOnce();
		expect(reset.pending()).toBe(false);
	});
	it('keeps failed requests retryable until accepted', async () => {
		resetPassword.mockRejectedValueOnce(
			new Error('account missing: private@example.test'),
		);
		reset.email.setValue('staff@example.test');
		await reset.submit();

		expect(reset.failed()).toBe(true);
		expect(failed).toHaveBeenCalledOnce();
		expect(reset.pending()).toBe(false);
		expect(reset.accepted()).toBe(false);
		await reset.submit();
		expect(reset.failed()).toBe(false);
		expect(reset.accepted()).toBe(true);
	});
	it.each([true, false])('ignores a stale completion after an address change (success: %s)', async success => {
		if (!success) resetPassword.mockRejectedValueOnce(new Error('offline'));
		reset.email.setValue('first@example.test');
		const request = reset.submit();
		reset.email.setValue('second@example.test');
		await request;
		expect(resetPassword).toHaveBeenCalledExactlyOnceWith('first@example.test');
		expect(failed).not.toHaveBeenCalled();
		expect(reset.failed()).toBe(false);
		expect(reset.accepted()).toBe(false);
		await reset.submit();
		expect(resetPassword).toHaveBeenLastCalledWith('second@example.test');
	});

	it('allows correcting an email after an accepted request', async () => {
		reset.email.setValue('first@example.test');
		await reset.submit();
		reset.clear();

		expect(reset.accepted()).toBe(false);
		expect(reset.email.value).toBe('');
		reset.email.setValue('second@example.test');
		await reset.submit();
		expect(resetPassword).toHaveBeenLastCalledWith('second@example.test');
	});
});
