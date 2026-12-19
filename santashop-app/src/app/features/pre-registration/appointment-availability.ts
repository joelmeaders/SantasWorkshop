import { type WritableSignal, computed, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { appointmentDays, hasSlotCapacity, sameAppointment, type AppointmentDay, type DateTimeSlot } from '@santashop/models';
import { interval, map, share } from 'rxjs';

const bookingClock = interval(1000).pipe(map(() => Date.now()), share());

export function isAvailable(slot: DateTimeSlot, now: number): boolean {
	return slot.enabled && slot.dateTime.valueOf() > now && hasSlotCapacity(slot);
}

export function availableAppointments(source: Signal<DateTimeSlot[] | null | undefined>): {
	slots: Signal<DateTimeSlot[]>;
	days: Signal<AppointmentDay[]>;
	choice: (slot: DateTimeSlot) => DateTimeSlot | undefined;
} {
	const now = toSignal(bookingClock, { initialValue: Date.now() });
	const slots = computed(() => (source() ?? []).filter((slot) => isAvailable(slot, now())));
	const days = computed(() => appointmentDays(slots()));
	// The schedule or the clock can change between rendering a row and its click.
	function choice(slot: DateTimeSlot): DateTimeSlot | undefined {
		const clickedAt = Date.now();
		if (!isAvailable(slot, clickedAt)) return undefined;
		return source()?.find((latest) => sameAppointment(latest, slot) && isAvailable(latest, clickedAt));
	}
	return { slots, days, choice };
}

interface ScheduleInputs {
	slots: Signal<DateTimeSlot[] | null | undefined>;
	busy: Signal<boolean>;
	canChooseDateTime: Signal<boolean>;
	expanded: WritableSignal<boolean>;
}

export class DraftSchedule {
	constructor(private readonly inputs: ScheduleInputs, private readonly selectSlot: (slot: DateTimeSlot) => void) {}

	public readonly slotsLoading = computed(() => this.inputs.slots() == null);
	private readonly availability = availableAppointments(this.inputs.slots);
	public readonly availableSlots = this.availability.slots;
	public readonly availableSlotDays = this.availability.days;

	public open(): void {
		if (this.inputs.canChooseDateTime()) this.inputs.expanded.set(true);
	}

	public select(slot: DateTimeSlot): void {
		if (this.inputs.busy() || !this.inputs.canChooseDateTime()) return;
		const choice = this.availability.choice(slot);
		if (!choice) return;
		this.selectSlot(choice);
		this.inputs.expanded.set(false);
	}
}
