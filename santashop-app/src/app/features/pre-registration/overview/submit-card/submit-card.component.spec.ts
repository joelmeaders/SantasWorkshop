import {
	createComponentWithoutTemplate,
	type ComponentInputs,
} from '../../../../../../../test-helpers/vitest';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SubmitCardComponent } from './submit-card.component';

describe('SubmitCardComponent', () => {
	let component: SubmitCardComponent;
	let fixture: ComponentInputs<SubmitCardComponent>;

	beforeEach(() => {
		fixture = createComponentWithoutTemplate(SubmitCardComponent);
		component = fixture.instance;
	});

	it('distinguishes a shopper returning to edits from a review reset on reconnect', () => {
		const reviewRequested = vi.fn().mockName('reviewRequested');
		const changesRequested = vi.fn().mockName('changesRequested');
		component.reviewRequested.subscribe(reviewRequested);
		component.changesRequested.subscribe(changesRequested);
		fixture.setInput('canSubmit', true);

		component.open();
		expect(component.expanded()).toBe(true);
		expect(reviewRequested).toHaveBeenCalledOnce();

		component.collapse();
		expect(component.expanded()).toBe(false);
		expect(changesRequested).not.toHaveBeenCalled();

		component.open();
		expect(reviewRequested).toHaveBeenCalledTimes(2);
		component.makeChanges();
		expect(component.expanded()).toBe(false);
		expect(changesRequested).toHaveBeenCalledOnce();
	});

	it('prevents incomplete or duplicate requests and clears credentials after editing', () => {
		const submitted = vi.fn();
		const updated = vi.fn();
		component.submitRequested.subscribe(submitted);
		component.emailUpdateRequested.subscribe(updated);
		const credentials = {
			emailAddress: 'holly@example.com',
			password: 'secret123',
		};
		fc.assert(
			fc.property(
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				(ready, busy, valid) => {
					submitted.mockClear();
					updated.mockClear();
					fixture.setInput('canSubmit', ready);
					fixture.setInput('busy', busy);
					component.submit();
					expect(submitted).toHaveBeenCalledTimes(
						ready && !busy ? 1 : 0,
					);

					component.openEmailUpdate();
					expect(component.emailUpdateOpen()).toBe(!busy);
					if (valid) component.changeEmailForm.setValue(credentials);
					component.updateEmail();
					if (valid && !busy)
						expect(updated).toHaveBeenCalledExactlyOnceWith(
							credentials,
						);
					else expect(updated).not.toHaveBeenCalled();
					component.completeEmailUpdate();
					expect(component.emailUpdateOpen()).toBe(false);
					expect(
						component.changeEmailForm.controls.password.value,
					).toBeFalsy();
				},
			),
			{ seed: 20261213, numRuns: 24 },
		);
	});
});
