import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
	AlertController, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonCol,
	IonContent, IonGrid, IonInput, IonItem, IonNote, IonRow, IonToolbar,
} from '@ionic/angular/standalone';
import { AuthService, existingEmailControl, SubmitOnEnterDirective } from '@santashop/core/admin';
import { canCheckInToken } from '@santashop/models';
import { config } from '../../../config';
import { HeaderComponent } from '../../shared/components/header/header.component';
import { presentAdminAlert } from '../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';

const genericFailure = 'Unable to sign in. Please check your email and password and try again.';

function signInFailure(error: unknown): { header: string; message: string } {
	const failure = error as { code?: unknown; message?: unknown } | null;
	const reason = typeof failure?.code === 'string' ? failure.code :
		typeof failure?.message === 'string' ? failure.message : '';
	if (reason.includes('auth/too-many-requests')) return {
		header: 'Account locked out', message: 'Too many sign-in attempts. Wait a few minutes and try again.',
	};
	if (reason.includes('auth/user-not-found')) return { header: 'Wrong Email Address', message: genericFailure };
	if (reason.includes('auth/wrong-password')) return { header: 'Wrong Password', message: genericFailure };
	return {
		header: 'Unknown Error',
		message: reason.includes('auth/network-request-failed') ? 'Check your internet connection and try again.' : genericFailure,
	};
}

@Component({
	selector: 'admin-sign-in',
	templateUrl: './sign-in.page.html',
	styleUrl: './sign-in.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		RouterLink, AdminTextPipe, HeaderComponent, ReactiveFormsModule, SubmitOnEnterDirective,
		IonContent, IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonItem, IonInput,
		IonNote, IonToolbar, IonButton, IonGrid, IonRow, IonCol,
	],
})
export class SignInPage {
	private readonly auth = inject(AuthService);
	private readonly router = inject(Router);
	private readonly alerts = inject(AlertController);
	public readonly environmentName = `${config.name}_${config.label}`;
	public readonly environmentVersion = config.version;
	protected readonly form = new FormGroup({
		emailAddress: existingEmailControl(),
		password: new FormControl('', { nonNullable: true, validators: Validators.required }),
	});
	protected readonly isSubmitting = signal(false);

	public async login(): Promise<void> {
		if (this.form.invalid || this.isSubmitting()) return;
		this.isSubmitting.set(true);
		try {
			await this.auth.login(this.form.getRawValue());
			const token = await this.auth.getCurrentUserToken();
			if (canCheckInToken(token?.claims) && await this.router.navigate(['/admin'])) return;
			await presentAdminAlert(this.alerts, () => ({
				header: 'Access Denied',
				message: 'Your account is signed in, but it does not have staff access. Contact an administrator if you need access.',
				buttons: ['Ok'],
			}));
		} catch (error) {
			await presentAdminAlert(this.alerts, () => ({ ...signInFailure(error), buttons: ['Ok'] }));
		} finally {
			this.isSubmitting.set(false);
		}
	}
}
