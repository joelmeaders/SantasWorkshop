import { readDateTime } from '../utility/date-time-format';
import { requireObject } from '../utility/callable-validation';
import { HttpsError } from 'firebase-functions/v2/https';
import type { Child, DateTimeSlot, PublicParameters, Registration } from '../models';
import { AgeGroup, ToyType, childAgeGroup, getZonedDateParts, hasSlotCapacity } from '../models';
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
	if (!receipt) return undefined;
	if (signature !== undefined) {
		if (receipt.operation !== operation || receipt.signature !== signature)
			throw new HttpsError('already-exists', 'This request ID was used for another action.');
		return true;
	}
	if (receipt.operation !== operation) {
		throw new HttpsError(
			'already-exists',
			'This mutation ID was already used for a different operation.',
		);
	}
	return receipt.result;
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

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;
const toUtcCalendarDate = (
	year: number,
	month: number,
	day: number,
): Date | undefined => {
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	date.setUTCHours(0, 0, 0, 0);
	if (
		date.getUTCFullYear() !== year ||
		date.getUTCMonth() !== month - 1 ||
		date.getUTCDate() !== day
	) {
		return undefined;
	}
	return date;
};

function birthCalendarDate(value: unknown): Date | undefined {
	const dateOnly = typeof value === 'string' && DATE_ONLY_PATTERN.exec(value);
	if (dateOnly) return toUtcCalendarDate(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));

	const date = readDateTime(value);
	if (!date) return undefined;
	// Midnight UTC is already a calendar date. Other instants use the shop's local day.
	if (date.valueOf() % 86_400_000 === 0) return date;
	const { year, month, day } = getZonedDateParts(date, SHOP_TIME_ZONE);
	return toUtcCalendarDate(year, month, day);
}

const requireBirthDate = (value: unknown): Date => {
	const date = birthCalendarDate(value);
	if (!date) throw new HttpsError('invalid-argument', 'Date of birth must be a valid date.');
	return date;
};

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

export function requireSlotId(value: unknown): string {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
		throw new HttpsError('invalid-argument', 'Slot ID is invalid.');
	}
	return value;
}

export function appointmentSelection(registration: Registration, slot: DateTimeSlot): Partial<Registration> {
	const { waitingList } = registration;
	return {
		dateTimeSlot: { id: slot.id, dateTime: slot.dateTime },
		...(waitingList?.active ? { waitingList: { ...waitingList, active: false } } : {}),
	};
}

const reviewRequired = { reason: 'appointment-review-required' };

export function requireEnabledCurrentSlot(
	slot: DateTimeSlot | undefined, slotId: string, now: Date, customer = true, reviewedDateTime?: unknown,
): DateTimeSlot {
	if (!slot) throw new HttpsError('not-found', 'The selected appointment no longer exists.', reviewRequired);
	const date = readDateTime(slot.dateTime);
	if (slot.programYear !== PROGRAM_YEAR || !slot.enabled || !hasSlotCapacity(slot) ||
		!date || (customer && date <= now)) {
		throw new HttpsError('failed-precondition', 'The selected appointment is no longer available.', reviewRequired);
	}
	if (reviewedDateTime !== undefined) requireReviewedAppointment(reviewedDateTime, date);
	const { dateTime, programYear, maxSlots, enabled } = slot;
	return { id: slot.id ?? slotId, dateTime, programYear, maxSlots, enabled };
}

// A missing review time on a saved draft must block final submission.
export function requireReviewedAppointment(reviewed: unknown, current: unknown): void {
	const expected = readDateTime(reviewed);
	if (!expected || expected.getTime() !== readDateTime(current)?.getTime())
		throw new HttpsError('failed-precondition', 'Please review the current appointment details.', reviewRequired);
}
