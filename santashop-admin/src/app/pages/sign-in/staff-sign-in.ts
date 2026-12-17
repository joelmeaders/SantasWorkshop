import { AlertController } from '@santashop/core/ui';
import { Injectable, inject, signal } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, existingEmailControl } from '@santashop/core/admin';
import { canCheckInToken } from '@santashop/models';
import { presentAdminAlert } from '../../shared/preferences/admin-overlays';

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

@Injectable()
export class StaffSignIn {
	private readonly auth = inject(AuthService);
	private readonly router = inject(Router);
	private readonly alerts = inject(AlertController);
	public readonly form = new FormGroup({
		emailAddress: existingEmailControl(),
		password: new FormControl('', { nonNullable: true, validators: Validators.required }),
	});
	public readonly isSubmitting = signal(false);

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
