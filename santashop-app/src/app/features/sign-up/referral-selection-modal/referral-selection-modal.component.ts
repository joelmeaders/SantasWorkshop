import { ChangeDetectionStrategy, Component, Input, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, type ValidatorFn } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import {
	IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonLabel, IonList,
	IonNote, IonSearchbar, IonText, IonTitle, IonToolbar, ModalController,
} from '@ionic/angular/standalone';
import { matchingReferrals, referringAgencies } from '@santashop/core/customer';
import {
	OTHER_REFERRAL_MIN_LENGTH as min, OTHER_REFERRAL_MAX_LENGTH as max, validOtherReferral,
} from '@santashop/models';

const otherReferral: ValidatorFn = ({ value }) => {
	const name = typeof value === 'string' ? value.trim() : '';
	if (!name) return { required: true };
	if (validOtherReferral(name)) return null;
	const actualLength = name.length;
	return actualLength < min
		? { minlength: { requiredLength: min, actualLength } }
		: { maxlength: { requiredLength: max, actualLength } };
};

const common = referringAgencies.slice(0, referringAgencies.indexOf('----------'));
const alphabetical = referringAgencies.filter((name) => name !== '----------' && !common.includes(name));

@Component({
	selector: 'app-referral-selection-modal',
	templateUrl: './referral-selection-modal.component.html',
	styleUrls: ['./referral-selection-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, TranslateModule, IonButton, IonButtons, IonContent, IonHeader, IonInput,
		IonItem, IonLabel, IonList, IonNote, IonSearchbar, IonText, IonTitle, IonToolbar,
	],
})
export class ReferralSelectionModalComponent {
	private readonly modalController = inject(ModalController);
	private readonly searchText = signal('');
	protected readonly sections = [
		{ key: 'common', label: 'REFERRAL.COMMON_OPTIONS' },
		{ key: 'alphabetical', label: 'REFERRAL.ALPHABETICAL' },
	] as const;
	public readonly referralGroups = computed(() => ({
		common: matchingReferrals(this.searchText(), common),
		alphabetical: matchingReferrals(this.searchText(), alphabetical),
	}));

	public readonly selectedReferral = signal<string | undefined>(undefined);
	public readonly otherForm = new FormGroup({
		other: new FormControl('', { nonNullable: true, validators: otherReferral }),
	});

	@Input()
	public set currentValue(value: string | undefined) {
		if (value?.startsWith('Other:')) {
			this.selectedReferral.set('Other');
			this.otherForm.controls.other.setValue(value.slice('Other:'.length));
		} else {
			this.selectedReferral.set(value || undefined);
			this.otherForm.controls.other.setValue('');
		}
	}

	public filter(event: CustomEvent<{ value?: string | null }>): void {
		this.searchText.set(event.detail?.value?.trim() ?? '');
	}

	public setChoice(choice?: string): void {
		const previousChoice = this.selectedReferral();
		this.selectedReferral.set(choice);
		this.searchText.set('');

		if (choice !== 'Other' || previousChoice !== 'Other') {
			this.otherForm.controls.other.setValue('');
		}
	}

	public async cancel(): Promise<void> {
		await this.modalController.dismiss(undefined, 'cancel');
	}

	public async save(): Promise<void> {
		const choice = this.selectedReferral();
		if (!choice) return;

		if (choice === 'Other') {
			const other = this.otherForm.controls.other.value.trim();
			this.otherForm.controls.other.setValue(other);
			if (this.otherForm.invalid) {
				this.otherForm.markAllAsTouched();
				return;
			}

			await this.modalController.dismiss(`Other:${other}`, 'confirm');
			return;
		}

		await this.modalController.dismiss(choice, 'confirm');
	}
}
