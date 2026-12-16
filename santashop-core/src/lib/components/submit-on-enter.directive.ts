import { Directive } from '@angular/core';

/** Do not submit repeated Enter or an Enter that commits text composition. */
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
