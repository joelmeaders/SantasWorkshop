import { ModalController } from '@santashop/core/ui';
import { Injectable, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, type ValidatorFn } from '@angular/forms';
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

@Injectable()
export class ReferralSelection {
	private readonly modalController = inject(ModalController);
	private readonly searchText = signal('');
	public readonly referralGroups = computed(() => ({
		common: matchingReferrals(this.searchText(), common),
		alphabetical: matchingReferrals(this.searchText(), alphabetical),
	}));

	public readonly selectedReferral = signal<string | undefined>(undefined);
	public readonly otherForm = new FormGroup({
		other: new FormControl('', { nonNullable: true, validators: otherReferral }),
	});

	public load(value: string | undefined): void {
		if (value?.startsWith('Other:')) {
			this.selectedReferral.set('Other');
			this.otherForm.controls.other.setValue(value.slice('Other:'.length));
		} else {
			this.selectedReferral.set(value || undefined);
			this.otherForm.controls.other.setValue('');
		}
	}

	public filter(value: string): void {
		this.searchText.set(value.trim());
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
