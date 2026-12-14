import { computed, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { getZonedDateKey, groupByDay, type DateTimeSlot } from '@santashop/models';
import { interval, map } from 'rxjs';

interface AppointmentDay {
	key: string;
	dateTime: Date;
	slots: DateTimeSlot[];
}

export function isUpcoming(slot: DateTimeSlot, now = Date.now()): boolean {
	return slot.enabled && slot.dateTime.valueOf() > now;
}

export function remainingCapacity(slot: DateTimeSlot): number {
	return Math.max(0, slot.maxSlots - (slot.slotsReserved ?? 0));
}

export function availableAppointments(source: Signal<DateTimeSlot[] | null | undefined>): {
	slots: Signal<DateTimeSlot[]>;
	days: Signal<AppointmentDay[]>;
} {
	const now = toSignal(interval(1000).pipe(map(() => Date.now())), { initialValue: Date.now() });
	const slots = computed(() => (source() ?? []).filter((slot) =>
		isUpcoming(slot, now()) && remainingCapacity(slot) > 0,
	));
	const days = computed(() => {
		const groups = groupByDay(slots(), (slot) => getZonedDateKey(slot.dateTime));
		return Array.from(groups, ([key, slots]) => ({ key, dateTime: slots[0].dateTime, slots }));
	});
	return { slots, days };
}

export function sameAppointment(current: DateTimeSlot | undefined, slot: DateTimeSlot): boolean {
	return !!current && current.id === slot.id && current.dateTime.getTime() === slot.dateTime.getTime();
}

export function requiresAppointmentReview(error: unknown): boolean {
	return (error as { details?: { reason?: string } })?.details?.reason === 'appointment-review-required';
}
