import type { DateTimeSlot } from './date-time-slot';

/** Immutable operational record of a registration cancellation. */
export interface RegistrationCancellation {
	uid: string;
	actorUid: string;
	cancelledOn: Date;
	programYear: number;
	/** Added by Registration Review, including records created before source was recorded. */
	originalSubmittedOn?: Date;
	source?: 'registration-review';
	previousDateTimeSlot?: Partial<DateTimeSlot>;
	supersededConfirmationCode: string;
	supersededQrCodeStoragePath: string;
	replacementConfirmationCode: string;
	replacementQrCodeStoragePath: string;
}
