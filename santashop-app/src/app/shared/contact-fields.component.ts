import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ControlContainer, FormGroupDirective, ReactiveFormsModule } from '@angular/forms';
import { IonInput, IonItem } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { NiceFormErrorPipe, type ContactControls } from '@santashop/core/customer';

@Component({
	selector: 'app-contact-fields',
	templateUrl: './contact-fields.component.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ReactiveFormsModule, IonInput, IonItem, NiceFormErrorPipe, TranslateModule],
	viewProviders: [{ provide: ControlContainer, useExisting: FormGroupDirective }],
	host: { '[class.signup]': 'signup()' },
	styles: [
		':host { display: contents; }',
		'ion-input { --background: var(--santa-snow); }',
		':host(.signup) ion-input, :host(.signup) ion-item { --background: #fff; }',
	],
})
export class ContactFieldsComponent {
	public readonly controls = input.required<ContactControls>();
	public readonly signup = input(false);
	protected readonly names = [
		{ key: 'firstName', label: 'SIGNUP.FIRST_NAME', autocomplete: 'given-name' },
		{ key: 'lastName', label: 'SIGNUP.LAST_NAME', autocomplete: 'family-name' },
	] as const;
}
