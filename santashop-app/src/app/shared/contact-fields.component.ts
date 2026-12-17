import { FieldDirective } from '@santashop/core/ui';
import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import { ControlContainer, FormGroupDirective, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { NiceFormErrorPipe, type ContactControls } from '@santashop/core/customer';

@Component({
	selector: 'app-contact-fields',
	templateUrl: './contact-fields.component.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ReactiveFormsModule, FieldDirective, NiceFormErrorPipe, TranslateModule],
	viewProviders: [{ provide: ControlContainer, useExisting: FormGroupDirective }],
	host: { '[class.signup]': 'signup()' },
	styles: [
		':host { display: contents; }',
		'shop-field { --background: var(--santa-snow); }',
		':host(.signup) shop-field, :host(.signup) .shop-item { --background: #fff; }',
	],
})
export class ContactFieldsComponent {
	public readonly controls = input.required<ContactControls>();
	public readonly signup = input(false);
	private readonly firstName = viewChild<ElementRef<HTMLInputElement>>('name');

	constructor() {
		afterNextRender(() => {
			if (this.signup() && document.activeElement === document.body) this.firstName()?.nativeElement.focus();
		});
	}

	protected readonly names = [
		{ key: 'firstName', label: 'SIGNUP.FIRST_NAME', autocomplete: 'given-name' },
		{ key: 'lastName', label: 'SIGNUP.LAST_NAME', autocomplete: 'family-name' },
	] as const;
}
