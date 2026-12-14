import * as fc from 'fast-check';

import { FormControl, Validators } from '@angular/forms';

import { expect, it } from 'vitest';
import { NiceFormErrorPipe } from './nice-form-error.pipe';

it('refreshes the first validation message on the same control, including transitions back to valid', () => {
	const pipe = new NiceFormErrorPipe();
	const control = new FormControl('', [
		Validators.required,
		Validators.maxLength(20),
		Validators.email,
	]);
	const update = (value: string, expected: string): void => {
		control.setValue(value);
		expect(pipe.transform(control)).toBe(expected);
	};
	fc.assert(
		fc.property(
			fc.stringMatching(/^[a-z]{1,7}$/),
			fc.integer({ min: 21, max: 60 }),
			(name, length) => {
				update('', 'FORM_ERRORS.REQUIRED');
				update(
					'a'.repeat(length) + '@example.test',
					'FORM_ERRORS.MAXLENGTH',
				);
				update(name, 'FORM_ERRORS.EMAIL');
				update(name + '@example.test', '');
			},
		),
		{ seed: 20261213, numRuns: 16, examples: [['valid', 21]] },
	);
});
