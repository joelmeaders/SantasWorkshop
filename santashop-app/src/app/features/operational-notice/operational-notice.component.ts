import { ChangeDetectionStrategy, Component, Injector, Input, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { IonButton, IonContent } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { AppStateService, AuthService, newAuthForm, SubmitOnEnterDirective } from '@santashop/core/customer';
import { defaultWaitingListSettings } from '@santashop/models';
import { CustomerLanguageService } from '../../core/services/customer-language.service';
import { ShopperAccessService } from '../../core/services/shopper-access.service';
import { CredentialFieldsComponent } from '../../shared/credential-fields.component';
import { SocialLinksComponent } from '../../shared/social-links.component';
import { WaitingListComponent } from '../waiting-list/waiting-list.component';

const notices = {
	maintenance: { image: 'maintenance', title: 'MAINTENANCE.1', messages: ['MAINTENANCE.2', 'MAINTENANCE.3'] },
	weather: { image: 'bad-weather', title: 'REG_CLOSED.1', messages: ['BAD_WEATHER.1', 'BAD_WEATHER.2'] },
	'registration-closed': { image: 'registration-closed', title: 'REG_CLOSED.1', messages: ['REG_CLOSED.4'] },
};
export type OperationalNoticeMode = keyof typeof notices;
type AccountError = 'SIGNIN.INVALID_CREDENTIALS' | 'WAITING_LIST.RESET_ERROR';

@Component({
	selector: 'app-operational-notice',
	templateUrl: './operational-notice.component.html',
	styleUrls: ['./operational-notice.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		SocialLinksComponent, TranslateModule, IonButton, IonContent, ReactiveFormsModule,
		CredentialFieldsComponent, WaitingListComponent, SubmitOnEnterDirective,
	],
})
export class OperationalNoticeComponent {
	private readonly appState = inject(AppStateService);
	private readonly auth = inject(AuthService);
	private readonly injector = inject(Injector);
	private readonly language = toSignal(inject(CustomerLanguageService).language$);
	private readonly messages = toSignal(this.appState.messageDoc$);
	public readonly message = computed(() => {
		const doc = this.messages();
		return (this.language() === 'es' ? doc?.messageEs : doc?.messageEn) || null;
	});
	public readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
	public readonly waitingListSettings = toSignal(this.appState.waitingListSettings$, {
		initialValue: defaultWaitingListSettings(),
	});
	public readonly manageMembership = new URLSearchParams(globalThis.location?.search).get('waitingList') === 'manage';
	public readonly signInForm = newAuthForm();
	public readonly showSignIn = signal(false);
	protected readonly busy = signal(false);
	protected readonly feedback = signal<AccountError | 'FORGOTPASS.EMAIL_SENT' | null>(null);

	@Input({ required: true }) public mode!: OperationalNoticeMode;

	protected get notice(): typeof notices[OperationalNoticeMode] {
		return notices[this.mode];
	}

	public get image(): string {
		return `assets/images/${this.notice.image}.png`;
	}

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
