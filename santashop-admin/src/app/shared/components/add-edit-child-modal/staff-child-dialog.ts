import { AlertController, ModalController } from '@santashop/core/ui';
import { presentAdminAlert } from '../../preferences/admin-overlays';
import { signal, Injectable, inject } from '@angular/core';
import type { Child } from '@santashop/models';
import { ChildEditor, PROGRAM_YEAR } from '@santashop/core/admin/firestore';

@Injectable()
export class StaffChildDialog {
	public readonly editor = new ChildEditor(signal(inject(PROGRAM_YEAR)));
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);

	public open(child?: Child): void {
		this.editor.open(child);
		void this.checkBirthday(this.editor.form.controls.dateOfBirth.value);
	}

	public async birthdaySelected(value?: string | null): Promise<void> {
		this.editor.birthdaySelected(value);
		await this.checkBirthday(value);
	}

	private async checkBirthday(value?: string | null): Promise<void> {
		if (!value || this.editor.form.controls.ageGroup.value) return;
		this.editor.form.controls.dateOfBirth.setValue(undefined);
		if (value >= this.editor.minBirthDate()) return;
		const alert = await presentAdminAlert(this.alertController, () => ({
			header: 'This child is too old',
			message: 'Children must be 11 years old or younger.',
			buttons: [{ text: 'Ok' }],
		}));
		await alert.onDidDismiss();
	}

	public async save(siblings: readonly Child[]): Promise<void> {
		const request = this.editor.save(siblings);
		if (request) await this.modalController.dismiss(request.child, request.isNew ? 'add' : 'edit');
	}

	public async cancel(): Promise<void> {
		await this.modalController.dismiss(undefined, 'cancelled');
	}
}
