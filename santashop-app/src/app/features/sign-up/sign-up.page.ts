import { ChangeDetectorRef, ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
	ModalController, IonContent, IonGrid, IonRow, IonCol, IonButton, IonIcon, IonLabel, IonCard,
	IonCardHeader, IonCardTitle, IonCardSubtitle, IonCardContent, IonList, IonItemGroup, IonItemDivider,
	IonNote, IonText, IonCheckbox, IonSpinner,
} from '@ionic/angular/standalone';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import {
	AnalyticsWrapper,
	AppStateService,
	NiceFormErrorPipe,
} from '@santashop/core/customer';
import { PrivacyPolicyModalComponent } from '../../shared/components/privacy-policy-modal/privacy-policy-modal.component';
import { TermsOfServiceModalComponent } from '../../shared/components/terms-of-service-modal/terms-of-service-modal.component';
import { CustomerDialogs } from '../../shared/customer-dialogs';
import { SignUpPageService } from './sign-up.page.service';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { ReferralSelectionModalComponent } from './referral-selection-modal/referral-selection-modal.component';
import { LanguageToggleComponent } from '../../shared/components/language-toggle/language-toggle.component';

import { addIcons } from 'ionicons';
import { arrowBackSharp } from 'ionicons/icons';

import { ContactFieldsComponent } from '../../shared/contact-fields.component';
import { CredentialFieldsComponent } from '../../shared/credential-fields.component';

@Component({
	selector: 'app-sign-up',
	templateUrl: './sign-up.page.html',
	styleUrls: ['./sign-up.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [SignUpPageService],
	imports: [
		ContactFieldsComponent, CredentialFieldsComponent, RouterLink, ReactiveFormsModule, TranslateModule,
		NiceFormErrorPipe, IonContent, IonGrid, IonRow, IonCol, IonButton, IonIcon, IonLabel, IonCard,
		IonCardHeader, IonCardTitle, IonCardSubtitle, IonCardContent, IonList, IonItemGroup, IonItemDivider,
		IonNote, IonText, IonCheckbox, IonSpinner, LanguageToggleComponent,
	],
})
export class SignUpPage {
	private readonly changeDetectorRef = inject(ChangeDetectorRef);
	private readonly viewService = inject(SignUpPageService);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly translateService = inject(TranslateService);
	private readonly modalController = inject(ModalController);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly appStateService = inject(AppStateService);

	public readonly form = this.viewService.form;
	protected readonly submitting = signal(false);

	public readonly createAccountEnabled = toSignal(
		this.appStateService.createAccountEnabled$,
		{ initialValue: undefined },
	);

	constructor() {
		addIcons({ arrowBackSharp });
	}

	public ionViewWillEnter(): void {
		this.analytics.logEvent('sign_up_started');
	}

	public async onCreateAccount(): Promise<void> {
		const email = this.form.controls.emailAddress.value;
		if (!email || this.submitting() || !this.createAccountEnabled()) return;
		this.submitting.set(true);
		try {
			const confirmed = await this.dialogs.confirm({
				header: 'SIGNUP.CONFIRM_EMAIL', message: 'SIGNUP.CONFIRM_EMAIL_MSG', subHeader: email,
				cancel: 'COMMON.GO_BACK', confirm: 'COMMON.YES', emphasize: 'confirm',
			});
			this.analytics.logEventWithParams('email_confirmation_dialog', {
				outcome: confirmed ? 'confirmed' : 'dismissed',
			});
			if (!confirmed || !this.createAccountEnabled() || email !== this.form.controls.emailAddress.value) return;
			this.analytics.logEvent('confirmed_email');
			await this.viewService.onboardUser();
		} finally {
			this.submitting.set(false);
		}
	}

	public async showReferralModal(): Promise<void> {
		const modal = await this.modalController.create({
			component: ReferralSelectionModalComponent,
			componentProps: {
				currentValue: this.form.controls.referredBy.value,
			},
		});

		await modal.present();
		const result = await modal.onDidDismiss<string>();

		if (result.role === 'confirm' && result.data) {
			this.form.controls.referredBy.setValue(result.data);
			this.form.controls.referredBy.markAsTouched();
			this.changeDetectorRef.markForCheck();
		}
	}

	public displayReferral(value: string | undefined): string {
		if (!value) return '';
		if (value.startsWith('Other:')) {
			return `${this.translateService.instant('REFERRAL.OTHER')}: ${value.slice('Other:'.length)}`;
		}

		return value;
	}

	public async showLegalDocument(document: 'privacy' | 'terms'): Promise<void> {
		const privacy = document === 'privacy';
		this.analytics.logEvent(privacy ? 'viewed_privacypolicy' : 'viewed_termsofservice');
		const modal = await this.modalController.create({
			component: privacy ? PrivacyPolicyModalComponent : TermsOfServiceModalComponent,
		});
		await modal.present();
	}
}
