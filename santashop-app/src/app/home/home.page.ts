import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
	AnalyticsWrapper, AppStateService, AuthService, ErrorHandlerService, newAuthForm,
	PasswordResetForm, SubmitOnEnterDirective, trackAnalyticsOperation,
} from '@santashop/core/customer';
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
		SubmitOnEnterDirective, SocialLinksComponent, PasswordToggleDirective, LanguageToggleComponent, RouterLink, ReactiveFormsModule,
		TranslateModule,
		FieldDirective,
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
	public readonly reset = new PasswordResetForm(
		(address) => trackAnalyticsOperation(this.analytics, 'password_reset_request', () => this.authService.resetPassword(address)),
		() => this.errorHandler.handleError({
			code: 'auth/password-reset-failed', message: 'Password reset failed',
			details: this.translate.instant('FORGOTPASS.TRY_AGAIN'),
		}, this.translate.instant('FORGOTPASS.UNABLE_TO_RESET')),
	);
	public readonly mode = toSignal(this.route.queryParamMap.pipe(
		map((params) => {
			const mode = params.get('mode');
			return mode === 'sign-in' || mode === 'reset' ? mode : 'choose';
		}),
	), { initialValue: 'choose' as const });

	public async onSignIn(): Promise<void> {
		const { emailAddress, password } = this.signInForm.getRawValue();
		if (this.signInForm.invalid || this.signingIn() || !emailAddress || !password) return;
		this.signingIn.set(true);
		try {
			const url = this.route.snapshot.queryParamMap.get('returnUrl');
			await this.dialogs.whileLoading(this.translate.instant('SIGNIN.SIGNING_IN'), () =>
				trackAnalyticsOperation(this.analytics, 'sign_in', () => this.authService.login({ emailAddress, password })),
			);

			await this.router.navigateByUrl(url?.startsWith('/pre-registration/') ? url : '/pre-registration/overview');
		} catch {
			await this.errorHandler.handleError({
				code: 'auth/sign-in-failed', message: 'Authentication failed',
				details: this.translate.instant('SIGNIN.INVALID_CREDENTIALS'),
			}, this.translate.instant('SIGNIN.UNABLE_TO_SIGN_IN'));
		} finally {
			this.signingIn.set(false);
		}
	}
}
