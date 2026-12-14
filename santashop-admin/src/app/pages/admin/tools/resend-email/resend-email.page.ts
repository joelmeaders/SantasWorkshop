import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import {
	AlertController, LoadingController, IonContent, IonCardHeader, IonList, IonItem, IonInput, IonButton,
	IonIcon, IonLabel, IonCheckbox,
} from '@ionic/angular/standalone';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import type { ResendRegistrationEmailRequest } from '@santashop/models';
import { firstValueFrom } from 'rxjs';
import { addIcons } from 'ionicons';
import { mailOutline } from 'ionicons/icons';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { adminMessage, withAdminLoading } from '../../../../shared/preferences/admin-overlays';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { LookupService } from '../../../../shared/services/lookup.service';

@Component({
	selector: 'admin-resend-email',
	templateUrl: './resend-email.page.html',
	styleUrls: ['./resend-email.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, ReactiveFormsModule, IonContent, IonCardHeader, IonList, IonItem,
		IonInput, IonButton, IonIcon, IonLabel, IonCheckbox,
	],
})
export class ResendEmailPage {
	public readonly language = inject(AdminLanguageService);
	private readonly lookup = inject(LookupService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly alerts = inject(AlertController);
	private readonly loading = inject(LoadingController);

	private readonly sending = signal(false);
	public readonly form = new FormGroup({
		recoverQueueId: new FormControl(''),
		acknowledgeUncertainDelivery: new FormControl(false, { nonNullable: true }),
		emailAddress: new FormControl<string | null>(null, Validators.email),
	});

	constructor() {
		addIcons({ mailOutline });
	}

	public get canSend(): boolean {
		const { recoverQueueId, emailAddress } = this.form.controls;
		return !this.sending() && this.form.valid && !!(recoverQueueId.value?.trim() || emailAddress.value);
	}

	public async searchAndSend(): Promise<void> {
		if (!this.canSend) return;
		this.sending.set(true);
		try {
			await this.queueEmail();
		} finally {
			this.sending.set(false);
		}
	}

	private async queueEmail(): Promise<void> {
		const values = this.form.getRawValue();
		const recoverQueueId = values.recoverQueueId?.trim();
		let address = values.emailAddress?.toLowerCase() ?? '';
		let request: ResendRegistrationEmailRequest;
		// A cancellation may have removed the active search index. Recover that exact queue record directly.
		if (recoverQueueId) {
			request = { recoverQueueId, acknowledgeUncertainDelivery: values.acknowledgeUncertainDelivery === true };
		} else {
			try {
				const index = await withAdminLoading(this.loading, 'Finding registration...', () =>
					firstValueFrom(this.lookup.getSearchIndexByEmailAddress$(address)));
				if (!index) {
					await adminMessage(this.alerts, 'Not Found', () =>
						this.language.text('No registration found with email address {{v0}}', { v0: address }));
					return;
				}
				request = { customerId: index.customerId };
				address = index.emailAddress;
			} catch (error) {
				return this.showError('Error - could not find customer', error);
			}
		}

		try {
			await withAdminLoading(this.loading, 'Creating email...', () =>
				this.functions.callableWrapper<ResendRegistrationEmailRequest, boolean>('callableResendRegistrationEmail')(request));
		} catch (error) {
			return this.showError('Error - could not send email', error);
		}
		const alert = await adminMessage(this.alerts, 'Email queued for sending', () => this.language.text(
			recoverQueueId
				? 'Recovery is queued for email job {{v0}}. Delivery has not yet been confirmed.'
				: 'The registration email is queued for {{v0}}. Delivery has not yet been confirmed.',
			{ v0: recoverQueueId || address },
		));
		await alert.onDidDismiss();
		this.reset();
	}

	private async showError(header: string, error: unknown): Promise<void> {
		const err = error as { details?: string; message?: string };
		await adminMessage(this.alerts, header, () =>
			this.language.text('An error occurred: {{v0}}', { v0: err.details ?? err.message }));
	}

	public reset(): void {
		this.form.reset();
	}
}
