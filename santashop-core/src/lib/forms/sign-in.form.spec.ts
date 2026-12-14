import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { newAuthForm } from './sign-in.form';

it('requires both credentials and rejects malformed short addresses', () => {
	const { emailAddress, password } = newAuthForm().controls;
	expect(emailAddress.hasError('required')).toBe(true);
	expect(password.hasError('required')).toBe(true);
	emailAddress.setValue('bad');
	expect(emailAddress.hasError('email')).toBe(true);
	expect(emailAddress.hasError('minlength')).toBe(true);
});
it('enforces email and password limits independently', () => {
	fc.assert(
		fc.property(
			fc.integer({ min: 1, max: 63 }),
			fc.integer({ min: 1, max: 60 }),
			(suffix, length) => {
				const form = newAuthForm();
				const emailAddress = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(suffix)}`;
				form.setValue({ emailAddress, password: 'a'.repeat(length) });
				expect(form.controls.emailAddress.hasError('maxlength')).toBe(
					emailAddress.length > 254,
				);
				expect(form.controls.password.hasError('minlength')).toBe(
					length < 8,
				);
				expect(form.controls.password.hasError('maxlength')).toBe(
					length > 40,
				);
				expect(form.valid).toBe(
					emailAddress.length <= 254 && length >= 8 && length <= 40,
				);
			},
		),
		{
			seed: 20261213,
			examples: [
				[61, 8],
				[61, 40],
				[62, 40],
				[10, 7],
				[10, 41],
			],
		},
	);
});
