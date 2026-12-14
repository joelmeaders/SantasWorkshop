import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormControl, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
	IonContent, IonGrid, IonRow, IonCol, IonButton, IonIcon, IonNote, IonSpinner, IonCard,
	IonCardContent, IonCardHeader, IonCardTitle, IonInput,
} from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
	AnalyticsWrapper, AppStateService, AuthService, ErrorHandlerService, newAuthForm, trackAnalyticsOperation,
} from '@santashop/core/customer';
import { addIcons } from 'ionicons';
import { arrowBackSharp } from 'ionicons/icons';
import { map } from 'rxjs';
import { config } from '../../config';
import { LanguageToggleComponent } from '../shared/components/language-toggle/language-toggle.component';
import { CustomerDialogs } from '../shared/customer-dialogs';
import { PasswordToggleDirective } from '../shared/password-toggle.directive';
import { SocialLinksComponent } from '../shared/social-links.component';

@Component({
	selector: 'app-home',
	templateUrl: 'home.page.html',
	styleUrls: ['home.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		SocialLinksComponent, PasswordToggleDirective, LanguageToggleComponent, RouterLink, ReactiveFormsModule,
		TranslateModule, IonContent, IonGrid, IonRow, IonCol, IonButton, IonIcon, IonNote, IonSpinner, IonCard,
		IonCardContent, IonCardHeader, IonCardTitle, IonInput,
	],
})
export class HomePage {
	private readonly appState = inject(AppStateService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly authService = inject(AuthService);
	private readonly errorHandler = inject(ErrorHandlerService);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly translate = inject(TranslateService);
	public readonly environmentName = `${config.name}_${config.label}`;
	public readonly environmentVersion = config.version;

	public readonly createAccountEnabled = toSignal(
		this.appState.createAccountEnabled$,
		{ initialValue: undefined },
	);
	public readonly signInForm = newAuthForm();
	protected readonly signingIn = signal(false);
	public readonly resetEmail = new FormControl('', {
		nonNullable: true,
		validators: [Validators.required, Validators.email],
	});
	public readonly resetEmailSent = signal(false);
	public readonly isResettingPassword = signal(false);
	public readonly mode = toSignal(this.route.queryParamMap.pipe(
		map((params) => {
			const mode = params.get('mode');
			return mode === 'sign-in' || mode === 'reset' ? mode : 'choose';
		}),
	), { initialValue: 'choose' as const });

	constructor() {
		addIcons({ arrowBackSharp });
	}

	public async onSignIn(): Promise<void> {
		const { emailAddress, password } = this.signInForm.getRawValue();
		if (this.signInForm.invalid || this.signingIn() || !emailAddress || !password) return;
		this.signingIn.set(true);
		try {
			await this.dialogs.whileLoading(this.translate.instant('SIGNIN.SIGNING_IN'), async () => {
				await trackAnalyticsOperation(this.analytics, 'sign_in', () => this.authService.login({ emailAddress, password }));
				const url = this.route.snapshot.queryParamMap.get('returnUrl');
				await this.router.navigateByUrl(url?.startsWith('/pre-registration/') ? url : '/pre-registration/overview');
			});
		} catch {
			await this.errorHandler.handleError({
				code: 'auth/sign-in-failed', message: 'Authentication failed',
				details: this.translate.instant('SIGNIN.INVALID_CREDENTIALS'),
			}, this.translate.instant('SIGNIN.UNABLE_TO_SIGN_IN'));
		} finally {
			this.signingIn.set(false);
		}
	}

	public async resetPassword(): Promise<void> {
		if (this.resetEmail.invalid || this.isResettingPassword()) return;
		const address = this.resetEmail.value;
		this.isResettingPassword.set(true);
		try {
			await trackAnalyticsOperation(this.analytics, 'password_reset_request', () => this.authService.resetPassword(address));
			if (this.resetEmail.value === address) this.resetEmailSent.set(true);
		} catch {
			await this.errorHandler.handleError(
				{
					code: 'auth/password-reset-failed',
					message: 'Password reset failed',
					details: this.translate.instant('FORGOTPASS.TRY_AGAIN'),
				},
				this.translate.instant('FORGOTPASS.UNABLE_TO_RESET'),
			);
		} finally {
			this.isResettingPassword.set(false);
		}
	}

	public resetPasswordForm(): void {
		this.resetEmail.reset();
		this.resetEmailSent.set(false);
	}
}
