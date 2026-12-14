import { computed, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { appointmentDays, hasSlotCapacity, sameAppointment, type AppointmentDay, type DateTimeSlot } from '@santashop/models';
import { interval, map, share } from 'rxjs';

const bookingClock = interval(1000).pipe(map(() => Date.now()), share());

function isAvailable(slot: DateTimeSlot, now: number): boolean {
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
	// The live feed or the clock can change between rendering a row and its click.
	function choice(slot: DateTimeSlot): DateTimeSlot | undefined {
		const clickedAt = Date.now();
		if (!isAvailable(slot, clickedAt)) return undefined;
		return source()?.find((latest) => sameAppointment(latest, slot) && isAvailable(latest, clickedAt));
	}
	return { slots, days, choice };
}

export function requiresAppointmentReview(error: unknown): boolean {
	return (error as { details?: { reason?: string } })?.details?.reason === 'appointment-review-required';
}
