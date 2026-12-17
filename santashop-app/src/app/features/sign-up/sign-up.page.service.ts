import { AlertController, type ShopLoading } from '@santashop/core/ui';
import { Injectable, OnDestroy, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import {
	AnalyticsWrapper, AuthService, ErrorHandlerService, FunctionsWrapper, trackAnalyticsOperation,
} from '@santashop/core/customer';
import type { IError, OnboardUser } from '@santashop/models';
import { firstValueFrom } from 'rxjs';
import { CustomerDialogs } from '../../shared/customer-dialogs';
import { newOnboardUserForm } from './sign-up.form';

type Recovery = 'account_exists' | 'sign_in_failed';

@Injectable()
export class SignUpPageService implements OnDestroy {
	private readonly auth = inject(AuthService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly functions = inject(FunctionsWrapper);
	private readonly router = inject(Router);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly errors = inject(ErrorHandlerService);
	private readonly alerts = inject(AlertController);
	private readonly translate = inject(TranslateService);

	private signupIntent?: { profile: string; mutationId: string };
	private signupInFlight = false;
	public readonly form = newOnboardUserForm();
	private readonly redirect = this.auth.currentUser$.subscribe((user) => {
		if (user && !this.signupInFlight) void this.router.navigate(['/pre-registration/overview']);
	});

	public ngOnDestroy(): void {
		this.redirect.unsubscribe();
	}

	public async onboardUser(): Promise<void> {
		if (this.signupInFlight) return;
		if (this.form.invalid) return this.form.markAllAsTouched();
		this.signupInFlight = true;
		try {
			// The deployed callable expects confirmation even when the form collects the password only once.
			const info = { ...this.form.value, password2: this.form.controls.password.value } as OnboardUser;
			const message = await firstValueFrom(this.translate.get('SIGNUP.CREATING_ACCOUNT'));
			const recovery = await this.dialogs.whileLoading(message, (loader) => this.register(info, loader));
			if (recovery) await this.offerRecovery(info.emailAddress, recovery);
			else await this.router.navigate(['pre-registration/overview']);
		} catch (cause) {
			const error = cause as IError;
			if (error?.code === 'functions/unauthenticated') {
				await this.errors.handleError(
					{ ...error, details: this.translate.instant('SIGNUP.VERIFICATION_FAILED_MESSAGE') },
					this.translate.instant('SIGNUP.VERIFICATION_FAILED'),
				);
			} else await this.errors.handleError(error);
		} finally {
			this.signupInFlight = false;
		}
	}

	private async register(info: OnboardUser, loader: ShopLoading): Promise<Recovery | undefined> {
		try {
			await trackAnalyticsOperation(this.analytics, 'create_account', () => this.createAccount(info));
		} catch (error) {
			if ((error as IError)?.code === 'functions/already-exists') return 'account_exists';
			throw error;
		}
		this.analytics.logEvent('account_created');
		loader.message = await firstValueFrom(this.translate.get('SIGNUP.SIGNING_IN'));
		const { emailAddress, password } = info;
		try {
			await trackAnalyticsOperation(this.analytics, 'signup_sign_in', () => this.auth.login({ emailAddress, password }));
		} catch {
			return 'sign_in_failed';
		}
		return undefined;
	}

	private async offerRecovery(emailAddress: string, reason: Recovery): Promise<void> {
		this.analytics.logEventWithParams('signup_recovery_shown', { reason });
		const exists = reason === 'account_exists';
		const alert = await this.alerts.create({
			header: this.translate.instant(exists ? 'SIGNUP.ACCOUNT_EXISTS' : 'SIGNUP.ACCOUNT_CREATED'),
			subHeader: emailAddress,
			message: this.translate.instant(exists ? 'SIGNUP.ACCOUNT_EXISTS_MESSAGE' : 'SIGNUP.ACCOUNT_CREATED_MESSAGE'),
			buttons: [
				{ text: this.translate.instant('FORGOTPASS.RESET_PASSWORD'), role: 'reset' },
				{ text: this.translate.instant('COMMON.SIGN_IN'), role: 'sign-in' },
			],
			backdropDismiss: false,
		});
		await alert.present();
		const { role } = await alert.onDidDismiss();
		const action = role === 'reset' ? 'reset' : role === 'sign-in' ? 'sign_in' : 'dismissed';
		this.analytics.logEventWithParams('signup_recovery_selected', { action });
		void this.router.navigate(['/'], { queryParams: { mode: role } });
	}

	private async createAccount(value: OnboardUser): Promise<void> {
		const preferredLanguage = this.translate.getCurrentLang() === 'es' ? 'es' : 'en';
		const profile = JSON.stringify([
			value.firstName, value.lastName, value.emailAddress, value.zipCode,
			value.referredBy, value.newsletter, value.legal, preferredLanguage,
		]);
		if (this.signupIntent?.profile !== profile)
			this.signupIntent = { profile, mutationId: crypto.randomUUID() };
		await this.functions.callableWrapper<OnboardUser, string>('newAccount')({
			...value, mutationId: this.signupIntent.mutationId, preferredLanguage,
		});
	}
}
