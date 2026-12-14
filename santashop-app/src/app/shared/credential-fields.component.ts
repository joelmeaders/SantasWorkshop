import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ControlContainer, FormGroupDirective, ReactiveFormsModule } from '@angular/forms';
import { IonInput, IonItem } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { NiceFormErrorPipe, type SignInForm } from '@santashop/core/customer';
import { PasswordToggleDirective } from './password-toggle.directive';

@Component({
	selector: 'app-credential-fields',
	templateUrl: './credential-fields.component.html',
	imports: [ReactiveFormsModule, IonInput, IonItem, NiceFormErrorPipe, PasswordToggleDirective, TranslateModule],
	viewProviders: [{ provide: ControlContainer, useExisting: FormGroupDirective }],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[class]': 'context()' },
	styles: [
		':host { display: contents; }',
		':host(.profile) ion-input { --background: var(--santa-snow); }',
		':host(.signup) ion-input, :host(.signup) ion-item { --background: #fff; }',
	],
})
export class CredentialFieldsComponent {
	public readonly controls = input.required<SignInForm>();
	public readonly context = input.required<'signup' | 'profile' | 'ticket'>();

	protected onEmailInput(): void {
		if (this.context() === 'profile') this.controls().password.reset();
	}
}
