import { FieldDirective } from '@santashop/core/ui';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { NgTemplateOutlet } from '@angular/common';
import { DestroyRef, computed, inject, signal, type Signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, UntypedFormGroup, Validators } from '@angular/forms';
import { map } from 'rxjs';
import type { Child, DateTimeSlot } from '@santashop/models';
import { FireRepoLite, PROGRAM_YEAR, readAppointmentSlots } from '@santashop/core/admin/firestore';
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

export abstract class StaffRegistration extends FamilyEditor {
	public readonly children = signal<Child[]>([]);
	public readonly form: UntypedFormGroup;
	public readonly availableSlots: Signal<Pick<DateTimeSlot, 'id' | 'dateTime'>[] | undefined>;
	private readonly slotRefresh = signal(0);
	protected readonly referral = new FormControl<string | null>(null, [
		Validators.required, Validators.minLength(4), Validators.maxLength(50),
	]);
	public readonly chosenReferrer = toSignal(this.referral.valueChanges, { initialValue: null });
	public readonly fields = [
		...nameFields,
		{ key: 'emailAddress', label: 'Email', placeholder: 'Parent email',
			min: null, max: null, error: 'Must be a valid email address' },
		{ key: 'zipCode', label: 'Zip Code', placeholder: '5 digit zip code',
			min: 5, max: 5, error: 'Enter 5 digit zip code' },
	];

	public readonly canSubmit: Signal<boolean>;

	protected constructor(public readonly onsite: boolean) {
		super();
		inject(DestroyRef).onDestroy(() => this.reset());
		if (onsite) {
			this.availableSlots = signal(undefined);
		} else {
			const repo = inject(FireRepoLite);
			const year = inject(PROGRAM_YEAR);
			this.availableSlots = rxResource({
				params: this.slotRefresh,
				stream: () => readAppointmentSlots(repo, year, 'open').pipe(
					map(slots => slots.map(({ id, dateTime }) => ({ id, dateTime }))),
				),
			}).value;
		}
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
		const status = toSignal(this.form.statusChanges, { initialValue: this.form.status });
		// A locked form can still retry the exact submission after an uncertain response.
		this.canSubmit = computed(() => !this.saving() && status() !== 'INVALID' && this.children().length > 0);
	}

	protected refreshSlots(): void {
		this.slotRefresh.update(version => version + 1);
	}

	public reset(): void {
		this.clearFamily();
		this.children.set([]);
		this.form.reset();
		this.form.enable();
	}

	public setChildren(children: Child[]): void {
		if (this.form.enabled && !this.saving()) this.children.set(children);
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
