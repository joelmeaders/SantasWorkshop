import { FieldDirective, ModalController } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { matchingReferrals, referringAgencies } from '@santashop/core/admin';
import { validOtherReferral } from '@santashop/models';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';

@Component({
	selector: 'admin-referral-modal',
	templateUrl: './referral-modal.component.html',
	styleUrls: ['./referral-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		FieldDirective,
	],
})
export class ReferralModalComponent {
	private readonly modalController = inject(ModalController);
	private readonly searchText = signal('');
	public readonly allReferrals = referringAgencies;
	public readonly referrals = computed(() => matchingReferrals(this.searchText()));
	public readonly referralChoice = signal<string | undefined>(undefined);
	public readonly otherName = signal('');
	public readonly validOtherName = computed(() => validOtherReferral(this.otherName()));

	public filter(value: string): void {
		this.searchText.set(value);
	}

	public async setValue(ref: string): Promise<void> {
		this.referralChoice.set(ref);
		if (ref !== 'Other') await this.modalController.dismiss(ref);
	}

	public async dismiss(): Promise<void> {
		await this.modalController.dismiss();
	}

	public async saveOther(): Promise<void> {
		if (!this.validOtherName()) return;
		await this.modalController.dismiss(`Other:${this.otherName().trim()}`);
	}
}
