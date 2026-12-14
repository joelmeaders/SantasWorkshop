import { NgTemplateOutlet } from '@angular/common';
import { inject, signal, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, UntypedFormGroup, Validators } from '@angular/forms';
import {
	AlertController, ModalController, IonButton, IonCheckbox, IonContent, IonIcon,
	IonInput, IonItem, IonItemDivider, IonLabel, IonListHeader, IonNote,
	IonSelect, IonSelectOption, IonText,
} from '@ionic/angular/standalone';
import type { Child, DateTimeSlot } from '@santashop/models';
import { addIcons } from 'ionicons';
import { checkmarkCircle, searchOutline } from 'ionicons/icons';
import { FireRepoLite, PROGRAM_YEAR, watchAppointmentSlots } from '@santashop/core/admin/firestore';
import { HeaderComponent } from '../../shared/components/header/header.component';
import { ManageChildrenComponent } from '../../shared/components/manage-children/manage-children.component';
import { ReferralModalComponent } from '../../shared/components/referral-modal/referral-modal.component';
import { nameControls, nameFields } from '../../shared/name-fields';
import { AdminDatePipe } from '../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';

export const registrationImports = [
	AdminTextPipe, AdminDatePipe, HeaderComponent, ReactiveFormsModule, ManageChildrenComponent,
	NgTemplateOutlet, IonButton, IonCheckbox, IonContent, IonIcon, IonInput, IonItem, IonItemDivider,
	IonLabel, IonListHeader, IonNote, IonSelect, IonSelectOption, IonText,
];

export abstract class StaffRegistration {
	private readonly modalController = inject(ModalController);
	protected readonly alertController = inject(AlertController);
	public readonly saving = signal(false);
	public readonly children = signal<Child[]>([]);
	public readonly chosenReferrer = signal('None Selected');
	public readonly form: UntypedFormGroup;
	public readonly availableSlots: Signal<DateTimeSlot[] | undefined>;
	protected readonly referral = new FormControl<string | null>(null, [
		Validators.required, Validators.minLength(4), Validators.maxLength(50),
	]);
	protected readonly fields = [
		...nameFields,
		{ key: 'emailAddress', label: 'Email', placeholder: 'Parent email',
			min: null, max: null, error: 'Must be a valid email address' },
		{ key: 'zipCode', label: 'Zip Code', placeholder: '5 digit zip code',
			min: 5, max: 5, error: 'Enter 5 digit zip code' },
	];

	protected constructor(protected readonly onsite: boolean) {
		addIcons({ searchOutline, checkmarkCircle });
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

	public ionViewWillLeave(): void {
		this.reset();
	}

	public reset(): void {
		this.children.set([]);
		this.chosenReferrer.set('None Selected');
		this.form.reset();
	}

	// An uncertain onsite submission must be retried with the original family.
	public async removeChild(childId: number): Promise<void> {
		if (this.form.enabled) this.children.update((list) => list.filter((c) => c.id !== childId));
	}

	public async editChild(child: Child): Promise<void> {
		if (this.form.enabled) this.children.update((list) => [...list.filter((c) => c.id !== child.id), child]);
	}

	public async addChild(child: Child): Promise<void> {
		if (this.form.enabled) this.children.update((list) => [...list, child]);
	}

	public async chooseReferral(): Promise<void> {
		if (this.form.disabled) return;
		const modal = await this.modalController.create({ component: ReferralModalComponent });
		await modal.present();
		const { data } = await modal.onDidDismiss<string>();
		if (data && this.form.enabled) {
			this.referral.setValue(data);
			this.chosenReferrer.set(data);
		}
	}
}
