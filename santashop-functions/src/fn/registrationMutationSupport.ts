import { readDateTime } from '../utility/date-time-format';
import { requireDocumentId, requireObject } from '../utility/callable-validation';
import { HttpsError } from 'firebase-functions/v2/https';
import type { Child, DateTimeSlot, PublicParameters, Registration } from '../models';
import { AgeGroup, ToyType, appointmentReviewRequired, childAgeGroup, getZonedDateKey, hasSlotCapacity, parseCalendarDate } from '../models';
import { registrationReceiptPolicy } from './registrationReceiptPolicy';
import {
	PROGRAM_YEAR,
	SHOP_TIME_ZONE,
} from '../utility/runtime-config';

export const MUTATION_RECEIPTS_SUBCOLLECTION = 'mutationReceipts';

export interface MutationReceipt {
	operation: string;
	signature?: string;
	result: true;
	completedOn: Date;
}

export const requireOpenPreRegistration = (
	parameters: PublicParameters | undefined,
): void => {
	if (
		!parameters?.registrationEnabled ||
		parameters.maintenanceModeEnabled ||
		parameters.weatherModeEnabled ||
		!parameters.admin?.preRegistrationEnabled
	) {
		throw new HttpsError(
			'failed-precondition',
			'Pre-registration is currently unavailable.',
		);
	}
};

export const requireDraftRegistration = (
	registration: Registration | undefined,
): Registration => {
	if (!registration) {
		throw new HttpsError('not-found', 'Registration record was not found.');
	}
	if (registration.registrationSubmittedOn) {
		throw new HttpsError(
			'failed-precondition',
			'Submitted registrations cannot be edited.',
		);
	}

	return registration;
};

export const getStoredMutationResult = (
	receipt: MutationReceipt | undefined,
	operation: string, signature?: string,
): true | undefined => {
	const decision = registrationReceiptPolicy(
		receipt !== undefined, receipt?.operation === operation,
		signature !== undefined, receipt?.signature === signature, receipt?.result === true,
	);
	if (decision === 'apply') return undefined;
	if (decision === 'replay') return true;
	throw new HttpsError('already-exists', signature === undefined
		? 'This mutation ID was already used for a different operation or has an invalid receipt.'
		: 'This request ID was used for another action or has an invalid receipt.');
};

const requireName = (value: unknown, label: string, maxLength: number): string => {
	if (typeof value !== 'string') {
		throw new HttpsError('invalid-argument', `${label} must be a string.`);
	}
	const normalized = value.trim();
	if (normalized.length < 2 || normalized.length > maxLength) {
		throw new HttpsError(
			'invalid-argument',
			`${label} must be between 2 and ${maxLength} characters.`,
		);
	}
	return normalized;
};

export const requireChildId = (value: unknown): number => {
	if (!Number.isSafeInteger(value) || (value as number) < 0) {
		throw new HttpsError('invalid-argument', 'Child ID must be a non-negative integer.');
	}
	return value as number;
};

function requireBirthDate(value: unknown): Date {
	const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
		? parseCalendarDate(value) : readDateTime(value);
	if (!date) throw new HttpsError('invalid-argument', 'Date of birth must be a valid date.');
	// Stored UTC midnights already represent calendar dates. Interpret other instants in Denver.
	if (date.valueOf() % 86_400_000 === 0) return date;
	return new Date(getZonedDateKey(date, SHOP_TIME_ZONE) + 'T00:00:00Z');
}

// Birth dates are normalized to UTC calendar days. Everyone has had their
// birthday by the program's December 31 cutoff.
const ageGroupFor = (birthDate: Date): AgeGroup => {
	const group = childAgeGroup(PROGRAM_YEAR - birthDate.getUTCFullYear());
	if (!group) throw new HttpsError('invalid-argument', 'Child is not within the eligible age range.');
	return group;
};

const requireToyType = (value: unknown, ageGroup: AgeGroup): ToyType => {
	if (!Object.values(ToyType).includes(value as ToyType)) {
		throw new HttpsError('invalid-argument', 'Toy type is invalid.');
	}
	if (ageGroup === AgeGroup.age02 && value !== ToyType.infant) {
		throw new HttpsError('invalid-argument', 'Infant children must use the infant toy type.');
	}
	if (ageGroup !== AgeGroup.age02 && value === ToyType.infant) {
		throw new HttpsError('invalid-argument', 'The infant toy type is only available to infant children.');
	}
	return value as ToyType;
};

export const canonicalizeChild = (value: unknown): Child => {
	const data = requireObject(value, ['id', 'firstName', 'lastName', 'dateOfBirth', 'toyType']);
	const dateOfBirth = requireBirthDate(data['dateOfBirth']);
	const ageGroup = ageGroupFor(dateOfBirth);

	return {
		id: requireChildId(data['id']),
		firstName: requireName(data['firstName'], 'First name', 20),
		lastName: requireName(data['lastName'], 'Last name', 25),
		dateOfBirth,
		ageGroup,
		toyType: requireToyType(data['toyType'], ageGroup),
		programYearAdded: PROGRAM_YEAR,
		enabled: true,
	};
};

export const requireCanonicalChildren = (children: Child[] | undefined): Child[] => {
	if (!children?.length) {
		throw new HttpsError('failed-precondition', 'At least one eligible child is required.');
	}

	return children.map((child) => canonicalizeChild({
		id: child.id,
		firstName: child.firstName,
		lastName: child.lastName,
		dateOfBirth: child.dateOfBirth,
		toyType: child.toyType,
	}));
};

export const requireSlotId = (value: unknown): string => requireDocumentId(value, 'Slot ID is invalid.');

export function appointmentSelection(registration: Registration, slot: DateTimeSlot): Partial<Registration> {
	const { waitingList } = registration;
	return {
		dateTimeSlot: { id: slot.id, dateTime: slot.dateTime },
		...(waitingList?.active ? { waitingList: { ...waitingList, active: false } } : {}),
	};
}

export function requireEnabledCurrentSlot(
	slot: DateTimeSlot | undefined, slotId: string, now: Date, customer = true, reviewedDateTime?: unknown,
): DateTimeSlot {
	if (!slot) throw new HttpsError('not-found', 'The selected appointment no longer exists.', appointmentReviewRequired);
	const date = readDateTime(slot.dateTime);
	if (slot.programYear !== PROGRAM_YEAR || !slot.enabled || !hasSlotCapacity(slot) ||
		!date || (customer && date <= now)) {
		throw new HttpsError('failed-precondition', 'The selected appointment is no longer available.', appointmentReviewRequired);
	}
	if (reviewedDateTime !== undefined) requireReviewedAppointment(reviewedDateTime, date);
	const { dateTime, programYear, maxSlots, enabled } = slot;
	return { id: slot.id ?? slotId, dateTime, programYear, maxSlots, enabled };
}

// A missing review time on a saved draft must block final submission.
export function requireReviewedAppointment(reviewed: unknown, current: unknown): Date {
	const expected = readDateTime(reviewed);
	if (!expected || expected.getTime() !== readDateTime(current)?.getTime())
		throw new HttpsError('failed-precondition', 'Please review the current appointment details.', appointmentReviewRequired);
	return expected;
}
