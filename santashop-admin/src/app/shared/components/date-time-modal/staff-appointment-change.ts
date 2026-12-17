import { liveAppointments, type AppointmentFeed } from '@santashop/core/admin/firestore';
import { AlertController, ModalController } from '@santashop/core/ui';
import { AdminLanguageService } from '../../preferences/admin-language.service';
import { presentAdminAlert } from '../../preferences/admin-overlays';
import { type Signal, computed, inject, signal } from '@angular/core';
import { type DateTimeSlot, appointmentDays, sameAppointment, hasSlotCapacity } from '@santashop/models';

export class StaffAppointmentChange {
	constructor(private readonly current: Signal<DateTimeSlot | undefined>, private readonly feed: Signal<AppointmentFeed | undefined>) {}

	private readonly language = inject(AdminLanguageService);
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);

	private readonly slots = liveAppointments(this.feed);
	public readonly availableSlots = computed(() => this.slots()?.filter(slot => slot.enabled && hasSlotCapacity(slot)) ?? []);
	public readonly choiceExpired = signal(false);
	public readonly availableDays = computed(() => appointmentDays(this.availableSlots()));

	public async selectDateTime(slot?: DateTimeSlot): Promise<void> {
		if (this.current() && (!slot || !(await this.confirmChangeDate()))) return;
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
