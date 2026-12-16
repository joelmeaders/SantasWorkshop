import { FieldDirective, SelectDirective, OptionDirective } from '@santashop/core/ui';
import { NgTemplateOutlet } from '@angular/common';
import { Directive, inject, signal, type Signal, OnDestroy } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, UntypedFormGroup, Validators } from '@angular/forms';
import type { Child, DateTimeSlot } from '@santashop/models';
import { FireRepoLite, PROGRAM_YEAR, watchAppointmentSlots } from '@santashop/core/admin/firestore';
import { FamilyEditor } from './family-editor';
import { HeaderComponent } from '../../shared/components/header/header.component';
import { ManageChildrenComponent } from '../../shared/components/manage-children/manage-children.component';
import { ReferralModalComponent } from '../../shared/components/referral-modal/referral-modal.component';
import { nameControls, nameFields } from '../../shared/name-fields';
import { AdminDatePipe } from '../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';

export const registrationImports = [
	AdminTextPipe, AdminDatePipe, HeaderComponent, ReactiveFormsModule, ManageChildrenComponent,
	NgTemplateOutlet, FieldDirective,
	SelectDirective, OptionDirective,
];

@Directive()
export abstract class StaffRegistration extends FamilyEditor implements OnDestroy {
	public readonly children = signal<Child[]>([]);
	public readonly form: UntypedFormGroup;
	public readonly availableSlots: Signal<DateTimeSlot[] | undefined>;
	protected readonly referral = new FormControl<string | null>(null, [
		Validators.required, Validators.minLength(4), Validators.maxLength(50),
	]);
	public readonly chosenReferrer = toSignal(this.referral.valueChanges, { initialValue: null });
	protected readonly fields = [
		...nameFields,
		{ key: 'emailAddress', label: 'Email', placeholder: 'Parent email',
			min: null, max: null, error: 'Must be a valid email address' },
		{ key: 'zipCode', label: 'Zip Code', placeholder: '5 digit zip code',
			min: 5, max: 5, error: 'Enter 5 digit zip code' },
	];

	protected readonly onsite: boolean;

	protected constructor(onsite: boolean) {
		super();
		this.onsite = onsite;
		this.availableSlots = onsite ? signal(undefined) : toSignal(
			watchAppointmentSlots(inject(FireRepoLite), inject(PROGRAM_YEAR), 'open'),
		);
		this.form = new UntypedFormGroup({
			...nameControls(),
			emailAddress: new FormControl(null, [Validators.required, Validators.email]),
			zipCode: new FormControl(null, [
				Validators.required, Validators.minLength(5), Validators.maxLength(5), Validators.pattern(/^\d{5}$/),
			]),
			newsletter: new FormControl(false, { nonNullable: true }),
			...(onsite ? { referral: this.referral } : {
				referredBy: this.referral,
				preferredLanguage: new FormControl('en', { nonNullable: true }),
				dateTimeSlot: new FormControl(null, Validators.required),
			}),
		});
	}

	protected abstract submit(): Promise<void>;

	public slotIndex(_: number, slot: DateTimeSlot): string {
		return slot.id ?? '';
	}

	public ngOnDestroy(): void {
		this.reset();
	}

	public reset(): void {
		this.clearFamily();
		this.children.set([]);
		this.form.reset();
		this.form.enable();
	}

	protected updateChildren(change: (children: Child[]) => Child[]): void {
		if (this.form.enabled) this.children.update(change);
	}

	public async chooseReferral(): Promise<void> {
		if (this.form.disabled) return;
		const current = this.currentFamily();
		const modal = await this.modalController.create({ component: ReferralModalComponent });
		await modal.present();
		const { data } = await modal.onDidDismiss<string>();
		if (current() && data && this.form.enabled) this.referral.setValue(data);
	}
}
