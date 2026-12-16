import { afterNextRender, ChangeDetectionStrategy, Component, inject, Injector, ViewChild } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
	IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent, IonInput,
} from '@ionic/angular/standalone';
import { AuthService, PasswordResetForm, SubmitOnEnterDirective } from '@santashop/core/admin';
import { HeaderComponent } from '../../shared/components/header/header.component';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-reset-password',
	templateUrl: './reset-password.page.html',
	styleUrl: './reset-password.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, RouterLink, AdminTextPipe, HeaderComponent, SubmitOnEnterDirective,
		IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent, IonInput,
	],
})
export class ResetPasswordPage {
	private readonly auth = inject(AuthService);
	private readonly injector = inject(Injector);
	@ViewChild('emailInput') private readonly emailInput?: IonInput;
	public readonly reset = new PasswordResetForm((address) => this.auth.resetPassword(address));

	public changeEmail(): void {
		this.reset.clear();
		afterNextRender(() => { void this.emailInput?.setFocus(); }, { injector: this.injector });
	}

	public async requestReset(): Promise<void> {
		const { email } = this.reset;
		email.setValue(email.value.trim());
		email.markAsTouched();
		if (email.invalid) await this.emailInput?.setFocus();
		else await this.reset.submit();
	}
}
