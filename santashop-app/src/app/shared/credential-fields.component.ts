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
	host: { '[attr.data-context]': 'context()' },
	styles: [
		':host { display: contents; }',
		':host([data-context="profile"]) ion-input { --background: var(--santa-snow); }',
		':host([data-context="signup"]) ion-input, :host([data-context="signup"]) ion-item { --background: #fff; }',
	],
})
export class CredentialFieldsComponent {
	public readonly controls = input.required<SignInForm>();
	public readonly context = input.required<'signup' | 'profile' | 'ticket' | 'notice'>();

	protected onEmailInput(): void {
		if (this.context() === 'profile') this.controls().password.reset();
	}
}
