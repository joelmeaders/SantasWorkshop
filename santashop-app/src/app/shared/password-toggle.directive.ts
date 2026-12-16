import { Directive, input } from '@angular/core';
import type { IonInput } from '@ionic/angular/standalone';

@Directive({
	selector: '[appPasswordToggle]',
	exportAs: 'appPasswordToggle',
	host: {
		class: 'password-toggle',
		slot: 'end',
		type: 'button',
		'(pointerdown)': '$event.preventDefault()',
		'(click)': 'toggle()',
	},
})
export class PasswordToggleDirective {
	public readonly appPasswordToggle = input.required<IonInput>();

	public get action(): string {
		return this.appPasswordToggle().type === 'password' ? 'COMMON.SHOW' : 'COMMON.HIDE';
	}

	protected toggle(): void {
		const field = this.appPasswordToggle();
		field.type = field.type === 'password' ? 'text' : 'password';
	}
}
