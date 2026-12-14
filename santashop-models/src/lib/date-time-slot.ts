export interface AppointmentRequest {
	mutationId: string;
	slotId: string;
	reviewedDateTime?: string;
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
