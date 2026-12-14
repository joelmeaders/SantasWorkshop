import { createAdminAlert } from '../../preferences/admin-overlays';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { Component, ChangeDetectionStrategy, OnInit, ChangeDetectorRef, inject, Input, signal } from '@angular/core';
import { UntypedFormControl, UntypedFormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import {
	AlertController, ModalController, IonHeader, IonToolbar, IonTitle, IonButton, IonContent,
	IonListHeader, IonNote, IonItemDivider, IonLabel, IonItem, IonInput, IonRadioGroup, IonRadio,
} from '@ionic/angular/standalone';
import { Child, AgeGroup, ToyType, childAgeGroup } from '@santashop/models';
import {
	yyyymmddToLocalDate, getAgeFromDate, MAX_BIRTHDATE, MIN_BIRTHDATE, PROGRAM_YEAR, dateToCalendarString,
} from '@santashop/core/admin/firestore';
import { nameControls, nameFields } from '../../name-fields';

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
export class AddEditChildModalComponent implements OnInit {
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);
	private readonly changeDetector = inject(ChangeDetectorRef);
	private readonly programYear =
		inject(PROGRAM_YEAR, { optional: true }) ?? new Date().getFullYear();

	@Input() public child?: Child;
	@Input() public markRequiredFields = false;

	public readonly nameFields = nameFields;
	public form: UntypedFormGroup = this.newForm();

	public readonly minBirthDate = dateToCalendarString(
		MIN_BIRTHDATE(this.programYear),
	);
	public readonly maxBirthDate = dateToCalendarString(
		MAX_BIRTHDATE(this.programYear),
	);

	public readonly isInfant = signal(false);

	public ngOnInit(): void {
		this.form = this.newForm(this.child);
		this.changeDetector.markForCheck();

		const child = this.child;
		if (child?.dateOfBirth) {
			const dob = dateToCalendarString(child.dateOfBirth);
			void this.birthdaySelected({ detail: { value: dob } });
		}
	}

	private newForm(child?: Child): UntypedFormGroup {
		return new UntypedFormGroup({
			id: new UntypedFormControl(child?.id),
			...nameControls(child),
			dateOfBirth: new UntypedFormControl(
				child?.dateOfBirth
					? dateToCalendarString(child.dateOfBirth)
					: undefined,
				Validators.compose([
					Validators.required,
					Validators.pattern(
						/20\d\d[- /.](0[1-9]|1[012])[- /.](0[1-9]|[12][0-9]|3[01])/,
					),
				]),
			),
			ageGroup: new UntypedFormControl(undefined, Validators.required),
			toyType: new UntypedFormControl(
				child?.toyType,
				Validators.required,
			),
		});
	}

	public async birthdaySelected(event?: { detail?: { value?: string | null } }): Promise<void> {
		const value = event?.detail?.value;
		if (!value?.startsWith('2')) return;

		const age = getAgeFromDate(yyyymmddToLocalDate(value), MAX_BIRTHDATE(this.programYear));
		const group = childAgeGroup(age);
		const controls = this.form.controls;
		if (!group) {
			await this.childTooOldAlert();
			controls['dateOfBirth'].setValue(undefined);
			return;
		}

		const infant = group === AgeGroup.age02;
		if (infant) controls['toyType'].setValue(ToyType.infant);
		else if (this.isInfant()) controls['toyType'].setValue(undefined);
		controls['ageGroup'].setValue(group);
		this.isInfant.set(infant);
	}

	private async childTooOldAlert(): Promise<void> {
		const alert = await createAdminAlert(this.alertController, () => ({
			header: 'This child is too old',
			message: 'Children must be 11 years old or younger.',
			buttons: [
				{
					text: 'Ok',
				},
			],
		}));

		await alert.present();
		await alert.onDidDismiss();
	}

	public async saveChild(): Promise<void> {
		if (this.form.invalid) return;
		const child: Child = this.form?.value;
		child.dateOfBirth = yyyymmddToLocalDate(
			this.form.controls['dateOfBirth'].value,
		);
		await this.dismiss(child);
	}

	public async dismiss(child?: Child): Promise<void> {
		let role: string;

		if (!child) {
			role = 'cancelled';
		} else if (child?.id) {
			role = 'edit';
		} else {
			child.id = Math.floor(Math.random() * 100000);
			role = 'add';
		}

		await this.modalController.dismiss(child, role);
	}
}
