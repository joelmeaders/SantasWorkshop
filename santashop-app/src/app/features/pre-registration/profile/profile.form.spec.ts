import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changePasswordForm } from './profile.form';

describe('changePasswordForm', () => {
	it('validates all password lengths and preserves the exact input', () => {
		const form = changePasswordForm();
		fc.assert(
			fc.property(
				fc.integer({ min: 0, max: 48 }),
				fc.boolean(),
				(length, padded) => {
					const password =
						padded && length >= 2
							? ' ' + 'x'.repeat(length - 2) + ' '
							: 'x'.repeat(length);
					form.setValue({
						oldPassword: 'old-password',
						newPassword: password,
					});
					expect(form.valid).toBe(length >= 8 && length <= 40);
					expect(form.value.newPassword).toBe(password);
				},
			),
			{
				seed: 20261210,
				numRuns: 50,
				examples: [
					[0, false],
					[7, true],
					[8, true],
					[40, true],
					[41, false],
				],
			},
		);
	});
});
