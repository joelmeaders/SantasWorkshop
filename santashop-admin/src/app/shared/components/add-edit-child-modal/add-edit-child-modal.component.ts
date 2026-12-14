import { presentAdminAlert } from '../../preferences/admin-overlays';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { Component, ChangeDetectionStrategy, OnInit, inject, Input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import {
	AlertController, ModalController, IonHeader, IonToolbar, IonTitle, IonButton, IonContent,
	IonListHeader, IonNote, IonItemDivider, IonLabel, IonItem, IonInput, IonRadioGroup, IonRadio,
} from '@ionic/angular/standalone';
import type { Child } from '@santashop/models';
import { ChildEditor, PROGRAM_YEAR, newChildId } from '@santashop/core/admin/firestore';
import { nameFields } from '../../name-fields';

@Component({
	selector: 'admin-add-edit-child-modal',
	templateUrl: './add-edit-child-modal.component.html',
	styleUrls: ['./add-edit-child-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, ReactiveFormsModule, IonHeader, IonToolbar, IonTitle, IonButton, IonContent,
		IonListHeader, IonNote, IonItemDivider, IonLabel, IonItem, IonInput, IonRadioGroup, IonRadio,
	],
})
export class AddEditChildModalComponent extends ChildEditor implements OnInit {
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);
	protected readonly editorYear = inject(PROGRAM_YEAR, { optional: true }) ?? new Date().getFullYear();

	@Input() public child?: Child;
	@Input() public siblings: readonly Child[] = [];
	@Input() public markRequiredFields = false;
	protected readonly childFields = [...nameFields, {
		key: 'dateOfBirth', label: 'Birth Date', min: null, max: null,
	}] as const;

	public ngOnInit(): void {
		const value = this.loadChild(this.child);
		if (value) void this.birthdaySelected({ detail: { value } });
	}

	public async birthdaySelected(event?: { detail?: { value?: string | null } }): Promise<void> {
		const value = event?.detail?.value;
		const { ageGroup, toyType } = this.birthdayChoices(value);
		this.form.patchValue({ ageGroup, toyType });
		if (ageGroup || !value) return;
		this.form.controls.dateOfBirth.setValue(undefined);
		if (value >= this.minBirthDate) return;
		const alert = await presentAdminAlert(this.alertController, () => ({
			header: 'This child is too old',
			message: 'Children must be 11 years old or younger.',
			buttons: [{ text: 'Ok' }],
		}));
		await alert.onDidDismiss();
	}

	public async saveChild(): Promise<void> {
		const child = this.editedChild();
		if (child) await this.dismiss(child);
	}

	public async dismiss(child?: Child): Promise<void> {
		if (!child) {
			await this.modalController.dismiss(undefined, 'cancelled');
			return;
		}
		const isNew = child.id === undefined;
		child.id ??= newChildId(this.siblings);
		await this.modalController.dismiss(child, isNew ? 'add' : 'edit');
	}
}
