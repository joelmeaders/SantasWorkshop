import { SocialLinksComponent } from '../shared/social-links.component';
import {
	ChangeDetectionStrategy,
	Component,
	inject,
	signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { config } from '../../config';

import { LanguageToggleComponent } from '../shared/components/language-toggle/language-toggle.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
	IonContent,
	IonGrid,
	IonRow,
	IonCol,
	IonButton,
	IonIcon,
	IonNote,
	IonSpinner,
	IonCard,
	IonCardContent,
	IonCardHeader,
	IonCardTitle,
	IonInput,
	LoadingController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackSharp } from 'ionicons/icons';
import {
	AppStateService,
	AnalyticsWrapper,
	trackAnalyticsOperation,
	AuthService,
	ErrorHandlerService,
	newAuthForm,
} from '@santashop/core/customer';
import { ReactiveFormsModule, FormControl, Validators } from '@angular/forms';
import { Auth } from '@santashop/models';
import { map } from 'rxjs/operators';

import { PasswordToggleDirective } from '../shared/password-toggle.directive';

@Component({
	selector: 'app-home',
	templateUrl: 'home.page.html',
	styleUrls: ['home.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		SocialLinksComponent,
		PasswordToggleDirective,
		IonContent,
		IonGrid,
		IonRow,
		IonCol,
		IonButton,
		IonIcon,
		IonNote,
		IonSpinner,
		IonCard,
		IonCardContent,
		IonCardHeader,
		IonCardTitle,
		IonInput,
		LanguageToggleComponent,
		RouterLink,
		ReactiveFormsModule,
		TranslateModule,
	],
})
export class HomePage {
	private readonly appState = inject(AppStateService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly authService = inject(AuthService);
	private readonly errorHandler = inject(ErrorHandlerService);
	private readonly loadingController = inject(LoadingController);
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
		if (this.signInForm.invalid) return;

		const loader = await this.loadingController.create({
			message: 'Signing in...',
		});
		await loader.present();

		try {
			await trackAnalyticsOperation(this.analytics, 'sign_in', () => this.authService.login(this.signInForm.getRawValue() as Auth));
			const requestedUrl = this.route.snapshot.queryParamMap.get('returnUrl');
			const returnUrl = requestedUrl?.startsWith('/pre-registration/')
				? requestedUrl
				: '/pre-registration/overview';
			await this.router.navigateByUrl(returnUrl);
		} catch {
			await this.errorHandler.handleError(
				{
					code: 'auth/sign-in-failed',
					message: 'Authentication failed',
					details: this.translate.instant('SIGNIN.INVALID_CREDENTIALS'),
				},
				this.translate.instant('SIGNIN.UNABLE_TO_SIGN_IN'),
			);
		} finally {
			await loader.dismiss().catch(() => false);
		}
	}

	public async resetPassword(): Promise<void> {
		if (this.resetEmail.invalid || this.isResettingPassword()) return;
		this.isResettingPassword.set(true);
		try {
			await trackAnalyticsOperation(this.analytics, 'password_reset_request', () => this.authService.resetPassword(this.resetEmail.value));
			this.resetEmailSent.set(true);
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
