import { getZonedDateKey, groupByDay } from './event-date-time';

export interface AppointmentRequest {
	mutationId: string;
	slotId: string;
	reviewedDateTime?: string;
}

export function reviewedAppointment(
	{ id, dateTime }: Pick<DateTimeSlot, 'id' | 'dateTime'>, mutationId: string,
): Required<AppointmentRequest> {
	if (!id) throw new Error('Appointment ID is required.');
	return { mutationId, slotId: id, reviewedDateTime: dateTime.toISOString() };
}

export interface ChangeAppointmentRequest extends AppointmentRequest {
	registrationUid?: string;
}

export interface DateTimeSlot {
	id?: string;

	programYear: number;

	dateTime: Date;

	maxSlots: number;

	slotsReserved?: number;

	enabled: boolean;

	lastUpdated?: Date;
}

export function hasSlotCapacity({ maxSlots, slotsReserved }: Pick<DateTimeSlot, 'maxSlots' | 'slotsReserved'>): boolean {
	return Number.isFinite(maxSlots) && (slotsReserved ?? 0) < maxSlots;
}

export interface AppointmentDay<T extends DateTimeSlot = DateTimeSlot> {
	dateKey: string;
	dateTime: Date;
	slots: T[];
}

export function appointmentDays<T extends DateTimeSlot>(slots: readonly T[]): AppointmentDay<T>[] {
	const days = groupByDay(slots, (slot) => getZonedDateKey(slot.dateTime));
	return Array.from(days, ([dateKey, slots]) => ({ dateKey, dateTime: slots[0].dateTime, slots }));
}

export function sameAppointment(current: DateTimeSlot | undefined, slot: DateTimeSlot): boolean {
	return !!current && current.id === slot.id && current.dateTime.getTime() === slot.dateTime.getTime();
}

export const appointmentReviewRequired = { reason: 'appointment-review-required' } as const;

export function requiresAppointmentReview(error: unknown): boolean {
	return (error as { details?: { reason?: string } })?.details?.reason === appointmentReviewRequired.reason;
}
