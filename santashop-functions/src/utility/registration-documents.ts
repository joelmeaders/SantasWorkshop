import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
	EMAIL_TEMPLATE_KEYS, type Registration, type RegistrationCancellation, type RegistrationEmail, type RegistrationSearchIndex, type User,
} from '../models';
import { formatRegistrationDateTime, type DateTimeValue } from './date-time-format';
import { clearedErrors, deliveryTimestamps } from './registration-delivery';
import { PROGRAM_YEAR } from './runtime-config';

type Contact = Pick<User, 'firstName' | 'lastName' | 'emailAddress' | 'zipCode'>;

// Only these fields belong on the registration. Keep consent, referrals and language on the user.
export function registrationContact({ firstName, lastName, emailAddress, zipCode }: Contact): Contact {
	return { firstName, lastName, emailAddress, zipCode };
}

type SearchContact = Omit<RegistrationSearchIndex, 'code' | 'customerId' | 'emailAddress'>;

export function searchContact(
	{ firstName, lastName, zipCode }: Pick<User, 'firstName' | 'lastName' | 'zipCode'>,
): SearchContact {
	return {
		firstName: firstName.toLowerCase(),
		lastName: lastName.toLowerCase(),
		displayFirstName: firstName,
		displayLastName: lastName,
		zip: zipCode,
	};
}

export function searchIndex(record: Registration, customerId: string): RegistrationSearchIndex {
	return {
		...searchContact({
			firstName: record.firstName ?? '',
			lastName: record.lastName ?? '',
			zipCode: record.zipCode ?? '',
		}),
		code: record.qrcode ?? '',
		customerId,
		emailAddress: record.emailAddress ?? '',
	};
}

export function cancellationDocuments(
	cancellationLogId: string, uid: string, actorUid: string, cancelledOn: Date,
	{ qrcode, qrCodeStoragePath, previousDateTimeSlot }: {
		qrcode: string; qrCodeStoragePath: string; previousDateTimeSlot?: Registration['dateTimeSlot'];
	},
): { log: RegistrationCancellation; changes: Partial<Registration> } {
	return {
		log: {
			uid, actorUid, cancelledOn, programYear: PROGRAM_YEAR, previousDateTimeSlot,
			supersededConfirmationCode: qrcode, supersededQrCodeStoragePath: qrCodeStoragePath,
			replacementConfirmationCode: qrcode, replacementQrCodeStoragePath: qrCodeStoragePath,
		},
		changes: {
			cancelledOn, cancelledByUid: actorUid, cancellationLogId,
			...(previousDateTimeSlot ? { previousDateTimeSlot } : {}),
			includedInCounts: false, includedInRegistrationStats: false,
			...deliveryTimestamps('reminderEmail', false),
		},
	};
}

interface DeliveryRequest {
	queuedOn: Date;
	deliveryRequestedOn: Date;
	deliveryState: 'queued';
}

function deliveryRequest(queuedOn: Date): DeliveryRequest {
	return { queuedOn, deliveryRequestedOn: queuedOn, deliveryState: 'queued' };
}

export function queuedDelivery(queuedOn: Date): DeliveryRequest & typeof clearedErrors {
	return { ...deliveryRequest(queuedOn), ...clearedErrors };
}

type AppointmentSource = 'registration-completion' | 'admin-preregistration' | 'date-time-change'
	| 'manual-resend' | 'scheduled-reminder';

interface AppointmentEmail extends RegistrationEmail, DeliveryRequest {
	registrationUid: string;
	appointmentDateTime: DateTimeValue;
	appointmentSlotId?: string;
	templateKey: string;
	queueSource: AppointmentSource;
}

export function appointmentEmail(
	registrationUid: string,
	record: Registration,
	slot: { id?: string; dateTime: DateTimeValue },
	queuedOn: Date,
	queueSource: AppointmentSource,
): AppointmentEmail {
	const reminder = queueSource === 'scheduled-reminder';
	return {
		registrationUid,
		code: record.qrcode,
		qrCodeStoragePath: record.qrCodeStoragePath,
		email: record.emailAddress,
		name: record.firstName,
		appointmentDateTime: slot.dateTime,
		formattedDateTime: formatRegistrationDateTime(slot.dateTime),
		appointmentSlotId: slot.id,
		templateKey: reminder ? EMAIL_TEMPLATE_KEYS.eventReminder : EMAIL_TEMPLATE_KEYS.registrationConfirmation,
		queueSource,
		...(reminder ? deliveryRequest(queuedOn) : queuedDelivery(queuedOn)),
	};
}

export function hasOriginalCode(snapshot: DocumentSnapshot, expected: Pick<Registration, 'qrcode' | 'qrCodeStoragePath'>): boolean {
	const registration = snapshot.data();
	return !!registration && registration['qrcode'] === expected.qrcode &&
		registration['qrCodeStoragePath'] === expected.qrCodeStoragePath;
}

export function qrReady(record: Registration): boolean {
	return Boolean(record.qrCodeStoragePath && record.qrCodeGeneratedOn && !record.qrCodeGenerationFailedOn);
}

type AccessChange = {
	disabled: boolean;
	reason: string | null;
	evidenceId: string | null;
	updatedBy: string;
	updatedAt: Date;
};

/** Keep the public access flag and both protected audit records atomic. */
export function recordShopperAccess(
	tx: Transaction, ref: DocumentReference, change: AccessChange, mode: 'replace' | 'merge',
): void {
	const { disabled } = change;
	const audit = ref.collection('audit');
	const record = { ...change, disposition: disabled ? 'disabled' : 'reviewed-and-cleared' };
	if (mode === 'merge') tx.set(ref, { disabled }, { merge: true });
	else tx.set(ref, { disabled });
	tx.set(audit.doc('current'), record);
	tx.create(audit.doc(), record);
}
