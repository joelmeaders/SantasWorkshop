import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators, type ValidationErrors } from '@angular/forms';
import {
	IonButton, IonContent, IonHeader, IonInput, IonItem, IonList, IonNote, IonSelect,
	IonSelectOption, IonTitle, IonToggle, IonToolbar, ModalController,
} from '@ionic/angular/standalone';
import {
	STAFF_PASSWORD_MIN_LENGTH, effectiveStaffRoles, reviewNeedsAdmin, validStaffDisplayName,
	type CreateStaffUser, type StaffAccount, type StaffRole, type UpdateStaffUser,
} from '@santashop/models';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';
import { REGISTRATION_REVIEW_READER } from '../stats/registration-review/registration-review-reader';

export const staffRoleLabels: Record<StaffRole, string> = {
	admin: 'Administrator',
	'registration-review': 'Registration review',
	checkin: 'Check-In',
};

@Component({
	selector: 'admin-user-editor',
	templateUrl: './user-editor.component.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, ReactiveFormsModule, IonHeader, IonToolbar, IonTitle, IonButton, IonContent,
		IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonToggle, IonNote,
	],
})
export class UserEditorComponent implements OnInit {
	private readonly modal = inject(ModalController);
	private readonly reviewConfigured = inject(REGISTRATION_REVIEW_READER, { optional: true }) !== null;
	private readonly builder = inject(NonNullableFormBuilder);

	@Input() public account?: StaffAccount;
	@Input() public isOwner = false;

	public readonly form = this.builder.group({
		emailAddress: ['', [Validators.required, Validators.email]],
		displayName: this.builder.control<string>('', (field) => validStaffDisplayName(field.value) ? null : { name: true }),
		roles: this.builder.control<StaffRole[]>([], [
			Validators.required,
			(field): ValidationErrors | null => Array.isArray(field.value) && reviewNeedsAdmin(field.value)
				? { reviewRequiresAdmin: true } : null,
		]),
		password: ['', Validators.minLength(STAFF_PASSWORD_MIN_LENGTH)],
		disabled: false,
	});

	public get isEdit(): boolean {
		return !!this.account;
	}

	public get roleOptions(): { value: StaffRole; label: string }[] {
		const roles: StaffRole[] = [];
		if (this.isOwner) {
			roles.push('admin');
			if (this.reviewConfigured || this.account?.roles.includes('registration-review')) roles.push('registration-review');
		}
		roles.push('checkin');
		return roles.map((value) => ({ value, label: staffRoleLabels[value] }));
	}

	public ngOnInit(): void {
		const { password, emailAddress } = this.form.controls;
		if (this.account) {
			password.removeValidators(Validators.required);
			emailAddress.disable();
		} else {
			password.addValidators(Validators.required);
			emailAddress.enable();
		}
		this.form.reset({
			emailAddress: this.account?.emailAddress ?? '',
			displayName: this.account?.displayName ?? '',
			roles: effectiveStaffRoles(this.account?.roles ?? []),
			disabled: this.account?.disabled ?? false,
		});
	}

	public async save(): Promise<void> {
		if (this.form.invalid) {
			this.form.markAllAsTouched();
			return;
		}
		const { emailAddress, displayName, password, disabled, roles } = this.form.getRawValue();
		const profile = { displayName: displayName.trim(), roles: effectiveStaffRoles(roles) };
		if (this.account) {
			const data: UpdateStaffUser = {
				uid: this.account.uid, ...profile, disabled, ...(password && { newPassword: password }),
			};
			await this.modal.dismiss(data, 'update');
		} else {
			const data: CreateStaffUser = { emailAddress, password, ...profile };
			await this.modal.dismiss(data, 'create');
		}
	}

	public async dismiss(): Promise<void> {
		await this.modal.dismiss(undefined, 'cancelled');
	}
}
