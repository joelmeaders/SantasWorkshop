import { ModalController } from '@santashop/core/ui';
import { type Signal, computed, inject } from '@angular/core';
import { type DateTimeSlot, sameAppointment } from '@santashop/models';
import { AppointmentSlots, timestampToDate } from '@santashop/core';
import { PreRegistrationService } from '../../../../core/services/pre-registration.service';
import { refreshAppointments } from '../../appointment-refresh';
import { availableAppointments } from '../../appointment-availability';

export class AppointmentChange {
	constructor(private readonly current: Signal<DateTimeSlot | undefined>) {}

	private readonly modalController = inject(ModalController);
	public readonly currentSlotValue = computed(() => {
		const slot = this.current();
		return slot && { ...slot, dateTime: timestampToDate(slot.dateTime) };
	});
	private readonly state = inject(AppointmentSlots).watch(
		refreshAppointments(inject(PreRegistrationService).hasCheckedIn$, this.currentSlotValue),
	);
	public readonly loading = computed(() => this.state() === undefined);
	public readonly loadFailed = computed(() => this.state() === null);
	private readonly availability = availableAppointments(this.state);
	public readonly filteredSlots = this.availability.slots;
	public readonly hasAlternatives = computed(() => this.filteredSlots().some((slot) => !this.isCurrentSlot(slot)));

	public readonly availableDays = this.availability.days;

	public async cancel(): Promise<void> {
		await this.modalController.dismiss(null, 'cancel');
	}

	public async selectSlot(slot: DateTimeSlot): Promise<void> {
		const choice = this.availability.choice(slot);
		if (choice && !this.isCurrentSlot(choice)) await this.modalController.dismiss(choice, 'confirm');
	}

	public isCurrentSlot(slot: DateTimeSlot): boolean {
		return sameAppointment(this.currentSlotValue(), slot);
	}
}
