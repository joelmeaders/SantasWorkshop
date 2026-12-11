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
});
