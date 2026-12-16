import { Directive, input } from '@angular/core';

@Directive({
	selector: '[appPasswordToggle]',
	exportAs: 'appPasswordToggle',
	host: {
		class: 'password-toggle',
		type: 'button',
		'(pointerdown)': '$event.preventDefault()',
		'(click)': 'toggle()',
	},
})
export class PasswordToggleDirective {
	public readonly appPasswordToggle = input.required<HTMLInputElement>();

	public get action(): string {
		return this.appPasswordToggle().type === 'password' ? 'COMMON.SHOW' : 'COMMON.HIDE';
	}

	protected toggle(): void {
		const field = this.appPasswordToggle();
		field.type = field.type === 'password' ? 'text' : 'password';
	}
}
