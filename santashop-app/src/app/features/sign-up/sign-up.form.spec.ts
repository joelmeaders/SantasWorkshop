import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { newOnboardUserForm } from './sign-up.form';

describe('newOnboardUserForm', () => {
	it('accepts valid long emails and enforces the backend maximum length', () => {
		const email = newOnboardUserForm().controls.emailAddress;
		fc.assert(
			fc.property(
				fc.integer({ min: 1, max: 260 }),
				fc.boolean(),
				(length, useAlias) => {
					const localPart =
						useAlias && length >= 5
							? `${'a'.repeat(length - 4)}+q-a`
							: 'a'.repeat(length);
					const address = `${localPart}@example.test`;
					email.setValue(address);
					expect(email.hasError('maxlength')).toBe(
						address.length > 254,
					);
					if (length <= 64) expect(email.valid).toBe(true);
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: [
					[28, true],
					[64, false],
					[241, false],
					[242, false],
				],
			},
		);
	});
	it('enforces inclusive name and password limits when the value changes or is cleared', () => {
		const { firstName, lastName, password } = newOnboardUserForm().controls;
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 50 }), (length) => {
				const value = 'A'.repeat(length);
				for (const name of [firstName, lastName]) {
					name.setValue(value);
					expect(name.valid).toBe(length >= 2 && length <= 25);
					expect(name.hasError('required')).toBe(!length);
				}
				password.setValue(value);
				expect(password.valid).toBe(length >= 8 && length <= 40);
			}),
			{
				seed: 20261213,
				numRuns: 24,
				examples: [[2], [0], [1], [25], [26], [7], [8], [40], [41]],
			},
		);
	});
});
