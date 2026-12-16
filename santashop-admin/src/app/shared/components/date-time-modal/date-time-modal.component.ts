import { AdminLanguageService } from '../../preferences/admin-language.service';
import { AdminTimeSlotPipe } from '../../preferences/admin-time-slot.pipe';
import { presentAdminAlert } from '../../preferences/admin-overlays';
import { AdminDatePipe } from '../../preferences/admin-date.pipe';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, Input, computed, inject, signal } from '@angular/core';
import {
	AlertController, ModalController, IonHeader, IonToolbar, IonTitle, IonButton, IonContent,
	IonList, IonListHeader, IonAccordionGroup, IonAccordion, IonItem, IonLabel, IonText,
	IonCard, IonCardHeader, IonNote,
} from '@ionic/angular/standalone';
import { type Observable, map, of, switchMap } from 'rxjs';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { type DateTimeSlot, appointmentDays, sameAppointment, hasSlotCapacity } from '@santashop/models';

@Component({
	selector: 'admin-date-time-modal',
	templateUrl: './date-time-modal.component.html',
	styleUrls: ['./date-time-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTimeSlotPipe, AdminTextPipe, AdminDatePipe, IonHeader, IonToolbar, IonTitle, IonButton, IonContent,
		IonList, IonListHeader, IonAccordionGroup, IonAccordion, IonItem, IonLabel, IonText, IonCard, IonCardHeader, IonNote,
	],
})
export class DateTimeModalComponent {
	private readonly language = inject(AdminLanguageService);
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);
	private readonly slotsInput = signal<Observable<DateTimeSlot[]>>(of([]));

	@Input() public currentSlot?: DateTimeSlot;
	@Input({ required: true })
	public set slots$(slots: Observable<DateTimeSlot[]>) {
		this.slotsInput.set(slots);
	}

	public readonly availableSlots = toSignal(toObservable(this.slotsInput).pipe(
		switchMap((slots) => slots),
		map((slots) => slots.filter((slot) => slot.enabled && hasSlotCapacity(slot))),
	), { initialValue: [] });
	public readonly choiceExpired = signal(false);
	public readonly availableDays = computed(() => appointmentDays(this.availableSlots()));

	public async selectDateTime(slot?: DateTimeSlot): Promise<void> {
		if (this.currentSlot && (!slot || !(await this.confirmChangeDate()))) return;
		const latest = slot && this.availableSlots().find((choice) => sameAppointment(slot, choice));
		this.choiceExpired.set(!!slot && !latest);
		if (!this.choiceExpired()) await this.dismiss(latest);
	}

	public spotsRemaining(slot: DateTimeSlot): string {
		if (!slot.enabled || !hasSlotCapacity(slot)) return this.language.text('Unavailable');
		const count = slot.maxSlots - (slot.slotsReserved ?? 0);
		return this.language.text(count === 1 ? '{{count}} spot' : '{{count}} spots', { count });
	}

	public async dismiss(slot?: DateTimeSlot): Promise<void> {
		await this.modalController.dismiss(slot);
	}

	private async confirmChangeDate(): Promise<boolean> {
		const alert = await presentAdminAlert(this.alertController, () => ({
			header: 'Confirm Changes',
			subHeader: 'Are you sure you want to change the date/time?',
			message: 'The slot this customer already has may no longer be available if you continue.',
			buttons: [
				{ text: 'Go Back', role: 'cancel' },
				{ text: 'Continue', role: 'confirm' },
			],
		}));
		return (await alert.onDidDismiss()).role === 'confirm';
	}
}
