import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { AppStateService, AuthService, newAuthForm } from '@santashop/core/customer';
import { CustomerLanguageService } from '../../core/services/customer-language.service';
import { ShopperAccessService } from '../../core/services/shopper-access.service';

type AccountError = 'SIGNIN.INVALID_CREDENTIALS' | 'WAITING_LIST.RESET_ERROR';

@Injectable()
export class NoticeAccount {
	private readonly appState = inject(AppStateService);
	private readonly auth = inject(AuthService);
	private readonly injector = inject(Injector);
	private readonly language = inject(CustomerLanguageService).language;
	private readonly messages = this.appState.messageDoc;
	public readonly message = computed(() => {
		const doc = this.messages();
		return (this.language() === 'es' ? doc?.messageEs : doc?.messageEn) || null;
	});
	public readonly user = this.auth.currentUser;
	public readonly waitingListSettings = this.appState.waitingListSettings;
	public readonly manageMembership = new URLSearchParams(globalThis.location?.search).get('waitingList') === 'manage';
	public readonly signInForm = newAuthForm();
	public readonly busy = signal(false);
	public readonly feedback = signal<AccountError | 'FORGOTPASS.EMAIL_SENT' | null>(null);

	public async signIn(): Promise<void> {
		if (this.signInForm.invalid) return;
		const { emailAddress, password } = this.signInForm.getRawValue();
		if (!emailAddress || !password) return;
		await this.run('SIGNIN.INVALID_CREDENTIALS', async () => {
			const credentials = await this.auth.login({ emailAddress, password });
			const uid = credentials?.user?.uid;
			if (!uid) return;
			try {
				await this.injector.get(ShopperAccessService).verify(uid);
			} catch (error) {
				if (this.user()?.uid !== uid) return;
				await this.auth.logout(false);
				throw error;
			}
		});
	}

	public async resetPassword(): Promise<void> {
		const email = this.signInForm.controls.emailAddress;
		const address = email.value;
		if (email.invalid || !address) return;
		await this.run('WAITING_LIST.RESET_ERROR', async () => {
			await this.auth.resetPassword(address);
			if (address === email.value) this.feedback.set('FORGOTPASS.EMAIL_SENT');
		});
	}

	private async run(error: AccountError, action: () => Promise<void>): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.feedback.set(null);
		try {
			await action();
		} catch {
			this.feedback.set(error);
		} finally {
			this.busy.set(false);
		}
	}
}
