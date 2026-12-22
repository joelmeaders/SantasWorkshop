import { EMAIL_TEMPLATE_KEYS, type Registration, type RegistrationEmail } from '../models';
import { normalizeDateTime, type DateTimeValue } from './date-time-format';

export const EMAIL_EVENT_MAX_AGE_MS = 30 * 60_000;
export const clearedErrors = { failedOn: false, lastErrorMessage: false, lastErrorDetails: false } as const;
export const clearedReview = { deliveryRequiresReviewOn: false, deliveryRequiresReviewReason: false } as const;
export const pendingProvider = { deliveryProviderAcceptedOn: false, deliveryProviderMessageId: false } as const;

export interface EmailJob extends Partial<RegistrationEmail> {
	registrationUid?: string;
	appointmentSlotId?: string;
	cancellationLogId?: string;
	appointmentDateTime?: DateTimeValue;
	templateKey?: string;
	queuedOn?: Date;
	queueSource?: string;
	deliveryRequestedOn?: Date;
	deliveryAttemptedOn?: Date;
	deliveryAttemptEventId?: string | false;
	deliveryAttemptCount?: number;
	deliveryProviderAcceptedOn?: Date | false;
	deliveryProviderMessageId?: string | false;
	deliveryRequiresReviewOn?: Date | false;
	deliveryCompletedOn?: Date;
	recoveryOfQueueId?: string;
	recoveryQueueId?: string;
	deliveryState?: 'preparing' | 'queued' | 'sending' | 'accepted' | 'sent' | 'failed'
		| 'superseded' | 'simulated' | 'suppressed';
}

export const isCancellation = (job: EmailJob): boolean => job.queueSource === 'registration-cancellation';

export const hasProviderAcceptance = (job: EmailJob): boolean =>
	!!(job.deliveryProviderMessageId || job.deliveryProviderAcceptedOn || job.deliveryState === 'accepted');

export const deliveryPrefix = (job: EmailJob): 'reminderEmail' | 'eventReminder' =>
	job.templateKey === EMAIL_TEMPLATE_KEYS.eventReminder ? 'eventReminder' : 'reminderEmail';

export function legacyRegistrationSentOn(job: EmailJob, registration?: Registration): Date | false | undefined {
	if (job.registrationUid || isCancellation(job)) return undefined;
	return registration?.[`${deliveryPrefix(job)}SentOn`];
}

// A new confirmation or reminder invalidates only that type's previous delivery status.
export function deliveryTimestamps(
	prefix: ReturnType<typeof deliveryPrefix>, queuedOn: Date | false, sentOn: Date | false = false,
): Partial<Registration> {
	return { [prefix + 'QueuedOn']: queuedOn, [prefix + 'SentOn']: sentOn, [prefix + 'FailedOn']: false };
}

function datesMatch(left?: DateTimeValue | false, right?: DateTimeValue | false): boolean {
	if (!left || !right) return false;
	try {
		return normalizeDateTime(left).getTime() === normalizeDateTime(right).getTime();
	} catch {
		return false;
	}
}

// Queues created before the field split keep the request time in the legacy field.
// Only the template distinguishes a reminder from a confirmation for those records.
function currentRequest(job: EmailJob, registration: Registration): Date | false | undefined {
	return deliveryPrefix(job) === 'eventReminder'
		? registration.eventReminderQueuedOn ?? registration.reminderEmailQueuedOn
		: registration.reminderEmailQueuedOn;
}

export function getSupersededReason(job: EmailJob, record?: Registration): string | undefined {
	if (!record) return 'The registration no longer exists.';
	if (isCancellation(job)) {
		if (!record.cancelledOn || (job.cancellationLogId && record.cancellationLogId !== job.cancellationLogId)) {
			return 'A newer registration state replaced this cancellation.';
		}
	} else {
		if (!record.registrationSubmittedOn || record.cancelledOn) return 'The registration is no longer active.';
		if (job.appointmentSlotId && record.dateTimeSlot?.id !== job.appointmentSlotId) {
			return 'A newer appointment replaced this email.';
		}
		if (job.registrationUid && !datesMatch(job.deliveryRequestedOn, currentRequest(job, record))) {
			return 'A newer email delivery request replaced this email.';
		}
	}
	if (!job.code || record.qrcode !== job.code) return 'A newer confirmation code replaced this email.';
	if (!job.email || record.emailAddress?.toLowerCase() !== job.email.toLowerCase()) {
		return 'The registration email address changed after this email was queued.';
	}
	if (!job.name || record.firstName !== job.name) return 'The registration name changed after this email was queued.';
	if (!isCancellation(job) && (!job.qrCodeStoragePath || record.qrCodeStoragePath !== job.qrCodeStoragePath)) {
		return 'A newer confirmation-code image replaced this email.';
	}
	return undefined;
}

// Recovery also needs an exact address, appointment or cancellation, and request time for legacy jobs.
export function recoveryMismatch(job: EmailJob, record?: Registration): string | undefined {
	const reason = getSupersededReason(job, record);
	if (reason || !record) return reason;
	const wrongEvent = isCancellation(job)
		? job.cancellationLogId !== record.cancellationLogId
		: job.appointmentSlotId !== record.dateTimeSlot?.id ||
			(job.appointmentDateTime && !datesMatch(job.appointmentDateTime, record.dateTimeSlot?.dateTime));
	if (job.email !== record.emailAddress || wrongEvent) return 'This email belongs to an older registration.';
	if (!isCancellation(job) && !datesMatch(job.deliveryRequestedOn ?? job.queuedOn, currentRequest(job, record))) {
		return 'A newer email request replaced this email.';
	}
	return undefined;
}
