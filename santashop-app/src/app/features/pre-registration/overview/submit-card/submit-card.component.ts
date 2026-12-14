import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { Auth, Child, DateTimeSlot } from '@santashop/models';
import { newAuthForm, TimeSlotPipe } from '@santashop/core/customer';
import { TranslateModule } from '@ngx-translate/core';
import { CredentialFieldsComponent } from '../../../../shared/credential-fields.component';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import {
	IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardSubtitle, IonCardTitle,
	IonIcon, IonItem, IonLabel, IonList,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { checkmarkCircleOutline } from 'ionicons/icons';
import { RegistrationChildrenComponent } from '../../registration-children.component';

export type EmailUpdateRequest = Auth;

@Component({
	selector: 'app-submit-card',
	templateUrl: './submit-card.component.html',
	styleUrls: ['./submit-card.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, CredentialFieldsComponent, RegistrationChildrenComponent, LocalizedDatePipe,
		TimeSlotPipe, TranslateModule, IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader,
		IonCardSubtitle, IonCardTitle, IonIcon, IonItem, IonLabel, IonList,
	],
})
export class SubmitCardComponent {
	public readonly children = input<Child[]>([]);
	public readonly dateTimeSlot = input<DateTimeSlot | null | undefined>();
	public readonly emailAddress = input('');
	public readonly canSubmit = input(false);
	public readonly busy = input(false);
	public readonly submitRequested = output<void>();
	public readonly emailUpdateRequested = output<EmailUpdateRequest>();
	public readonly reviewRequested = output<void>();
	public readonly changesRequested = output<void>();
	public readonly expanded = signal(false);
	public readonly emailUpdateOpen = signal(false);
	public readonly changeEmailForm = newAuthForm();

	constructor() {
		addIcons({ checkmarkCircleOutline });
		effect(() => {
			if (
				typeof window !== 'undefined' &&
				window.location.hash === '#review' &&
				this.canSubmit()
			) {
				this.expanded.set(true);
			}
		});
	}

	public open(): void {
		if (!this.canSubmit()) return;
		this.expanded.set(true);
		this.reviewRequested.emit();
	}

	public makeChanges(): void {
		this.expanded.set(false);
		this.changesRequested.emit();
	}

	public submit(): void {
		if (this.canSubmit() && !this.busy()) this.submitRequested.emit();
	}

	public openEmailUpdate(): void {
		if (!this.busy()) this.emailUpdateOpen.set(true);
	}

	public cancelEmailUpdate(): void {
		this.changeEmailForm.reset();
		this.emailUpdateOpen.set(false);
	}

	public updateEmail(): void {
		if (this.changeEmailForm.invalid || this.busy()) {
			this.changeEmailForm.markAllAsTouched();
			return;
		}
		const value = this.changeEmailForm.getRawValue();
		this.emailUpdateRequested.emit({
			emailAddress: value.emailAddress!,
			password: value.password!,
		});
	}

	public completeEmailUpdate(): void {
		this.cancelEmailUpdate();
	}
}
