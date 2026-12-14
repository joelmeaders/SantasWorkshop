import { Directive } from '@angular/core';

/** Ionic's shadow submit button cannot trigger implicit submission from a text field. */
@Directive({
	selector: 'form[coreSubmitOnEnter]',
	host: { '(keydown)': 'onKey($event)' },
})
export class SubmitOnEnterDirective {
	protected onKey(event: KeyboardEvent): void {
		if (event.key !== 'Enter' || event.defaultPrevented || !(event.target instanceof HTMLInputElement)) return;
		event.preventDefault();
		if (event.repeat || event.isComposing || event.keyCode === 229) return;
		(event.currentTarget as HTMLFormElement).requestSubmit();
	}
}
