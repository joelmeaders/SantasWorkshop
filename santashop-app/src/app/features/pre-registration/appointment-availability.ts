import { computed, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { getZonedDateKey, groupByDay, hasSlotCapacity, type DateTimeSlot } from '@santashop/models';
import { interval, map, share } from 'rxjs';

const bookingClock = interval(1000).pipe(map(() => Date.now()), share());

export interface AppointmentDay {
	key: string;
	dateTime: Date;
	slots: DateTimeSlot[];
}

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
	const days = computed(() => {
		const groups = groupByDay(slots(), (slot) => getZonedDateKey(slot.dateTime));
		return Array.from(groups, ([key, slots]) => ({ key, dateTime: slots[0].dateTime, slots }));
	});
	// The live feed or the clock can change between rendering a row and its click.
	function choice(slot: DateTimeSlot): DateTimeSlot | undefined {
		const clickedAt = Date.now();
		if (!isAvailable(slot, clickedAt)) return undefined;
		return source()?.find((latest) => sameAppointment(latest, slot) && isAvailable(latest, clickedAt));
	}
	return { slots, days, choice };
}

export function sameAppointment(current: DateTimeSlot | undefined, slot: DateTimeSlot): boolean {
	return !!current && current.id === slot.id && current.dateTime.getTime() === slot.dateTime.getTime();
}

export function requiresAppointmentReview(error: unknown): boolean {
	return (error as { details?: { reason?: string } })?.details?.reason === 'appointment-review-required';
}
