import { signal } from '@angular/core';
import { expect, it } from 'vitest';
import { ReviewEmail } from './review-email';

it('only releases complete credentials while idle and clears them after editing', () => {
	const busy = signal(false);
	const email = new ReviewEmail(busy);
	const credentials = { emailAddress: 'holly@example.com', password: 'secret123' };
	email.open();
	expect(email.editing()).toBe(true);
	expect(email.request()).toBeUndefined();
	email.form.setValue(credentials);
	busy.set(true);
	expect(email.request()).toBeUndefined();
	busy.set(false);
	expect(email.request()).toEqual(credentials);
	email.close();
	expect(email.form.controls.password.value).toBeFalsy();
	busy.set(true);
	email.open();
	expect(email.editing()).toBe(false);
});
