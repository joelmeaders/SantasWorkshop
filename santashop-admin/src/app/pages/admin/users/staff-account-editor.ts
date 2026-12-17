import { ModalController } from '@santashop/core/ui';
import { computed, type Signal, inject } from '@angular/core';
import { NonNullableFormBuilder, Validators, type ValidationErrors } from '@angular/forms';
import {
	STAFF_PASSWORD_MIN_LENGTH, effectiveStaffRoles, reviewNeedsAdmin, validStaffDisplayName,
	type CreateStaffUser, type StaffAccount, type StaffRole, type UpdateStaffUser,
} from '@santashop/models';
import { REGISTRATION_REVIEW_READER } from '../stats/registration-review/registration-review-reader';

export const staffRoleLabels: Record<StaffRole, string> = {
	admin: 'Administrator',
	'registration-review': 'Registration review',
	checkin: 'Check-In',
};

export class StaffAccountEditor {
	constructor(private readonly account: Signal<StaffAccount | undefined>, private readonly isOwner: Signal<boolean>) {}

	private readonly modal = inject(ModalController);
	private readonly reviewConfigured = inject(REGISTRATION_REVIEW_READER, { optional: true }) !== null;
	private readonly builder = inject(NonNullableFormBuilder);

	public readonly isEdit = computed(() => !!this.account());
	public readonly form = computed(() => {
		const account = this.account();
		const minimum = Validators.minLength(STAFF_PASSWORD_MIN_LENGTH);
		return this.builder.group({
			emailAddress: [{ value: account?.emailAddress ?? '', disabled: !!account }, [Validators.required, Validators.email]],
			displayName: this.builder.control(account?.displayName ?? '', [
				Validators.required,
				(field): ValidationErrors | null => validStaffDisplayName(field.value) ? null : { name: true },
			]),
			roles: this.builder.control<StaffRole[]>(effectiveStaffRoles(account?.roles ?? []), [
				Validators.required,
				(field): ValidationErrors | null => Array.isArray(field.value) && reviewNeedsAdmin(field.value)
					? { reviewRequiresAdmin: true } : null,
			]),
			password: ['', account ? [minimum] : [Validators.required, minimum]],
			disabled: account?.disabled ?? false,
		});
	});

	public readonly roleOptions = computed(() => {
		const roles: StaffRole[] = [];
		if (this.isOwner()) {
			roles.push('admin');
			if (this.reviewConfigured || this.account()?.roles.includes('registration-review')) roles.push('registration-review');
		}
		roles.push('checkin');
		return roles.map((value) => ({ value, label: staffRoleLabels[value] }));
	});

	public async save(): Promise<void> {
		const form = this.form();
		const account = this.account();
		if (form.invalid) {
			form.markAllAsTouched();
			return;
		}
		const { emailAddress, displayName, password, disabled, roles } = form.getRawValue();
		const profile = { displayName: displayName.trim(), roles: effectiveStaffRoles(roles) };
		if (account) {
			const data: UpdateStaffUser = {
				uid: account.uid, ...profile, disabled, ...(password && { newPassword: password }),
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
