import type { DocumentReference, DocumentSnapshot, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { COLLECTION_SCHEMA, type Registration } from '../models';
import admin from '../firebase-admin';
import { REMINDER_EMAIL_SENDING_STALE_MINUTES } from '../utility/runtime-config';
import { getEmailSendClient } from '../utility/email-transport';
import { isEmailSink, recordSimulatedEmail } from '../../../scripts/load/functions/email-isolation';
import { isEmailSendingEnabled } from '../utility/email-sending';
import { getErrorCode, serializeError } from '../utility/errors';
import { createFunctionLogger } from '../utility/observability';
import { normalizeDateTime } from '../utility/date-time-format';
import {
	EMAIL_EVENT_MAX_AGE_MS, clearedErrors, clearedReview, pendingProvider, deliveryPrefix, deliveryTimestamps,
	getSupersededReason, hasProviderAcceptance, isCancellation, legacyRegistrationSentOn, type EmailJob,
} from '../utility/registration-delivery';
import { prepareMessage, type RegistrationMessage, type ResolvedEmailPayload } from '../utility/registration-message';

const log = createFunctionLogger('sendRegistrationEmail');
export const EMAIL_PREPARATION_MAX_ATTEMPTS = 3;
const PREPARATION_LEASE_MS = 150_000;
const SENDING_LEASE_MS = REMINDER_EMAIL_SENDING_STALE_MINUTES * 60_000;
const UNCERTAIN = 'Provider acceptance is unknown; automatic resend was skipped.';

interface EmailTriggerMetadata {
	eventTime?: string;
	eventId?: string;
}

interface DeliveryContext {
	registrationUid: string;
	emailDocRef: DocumentReference;
	registrationDocRef: DocumentReference;
	document: EmailJob;
	registration?: Registration;
}

interface EmailDeliveryResponse {
	MessageId?: string;
	$metadata?: { httpStatusCode?: number };
}

class QueueDocumentMissingError extends Error {}

const readRegistration = (snapshot: DocumentSnapshot): Registration | undefined =>
	snapshot.exists ? snapshot.data() as Registration : undefined;

async function loadEmailTriggerContext(trigger: QueryDocumentSnapshot): Promise<DeliveryContext | undefined> {
	if (!trigger.data()) return undefined;
	const db = admin.firestore();
	const emailDocRef = db.doc(`${COLLECTION_SCHEMA.tmpRegistrationEmails}/${trigger.id}`);
	const current = await emailDocRef.get();
	if (!current.exists) return undefined;
	const document = current.data() as EmailJob;
	const registrationUid = document.registrationUid ?? trigger.id;
	const registrationDocRef = db.doc(`${COLLECTION_SCHEMA.registrations}/${registrationUid}`);
	const registration = readRegistration(await registrationDocRef.get());
	return { registrationUid, emailDocRef, registrationDocRef, document, registration };
}

// Queue writes are updates only. A delayed event must never recreate a deleted job.
async function updateQueueDocument(context: DeliveryContext, updates: Record<string, unknown>): Promise<void> {
	try {
		await context.emailDocRef.update(updates);
	} catch (error) {
		// Only a missing queue write cancels work. Other NOT_FOUND errors remain errors.
		if (typeof error === 'object' && error !== null && 'code' in error && error.code === 5) {
			throw new QueueDocumentMissingError('The queued email was deleted.');
		}
		throw error;
	}
}

function requestedOn(job: EmailJob, fallback: Date): Date {
	const value = job.deliveryRequestedOn ?? job.queuedOn;
	return value ? normalizeDateTime(value) : fallback;
}

function canPrepare(job: EmailJob): boolean {
	if (job.deliveryState === undefined || job.deliveryState === 'queued') return true;
	return job.deliveryState === 'preparing' && !!job.deliveryAttemptedOn
		&& Date.now() - normalizeDateTime(job.deliveryAttemptedOn).getTime() >= PREPARATION_LEASE_MS;
}

const superseded = (reason: string, completedOn: Date) => ({
	...clearedErrors,
	deliveryState: 'superseded',
	deliveryCompletedOn: completedOn,
	deliveryRequiresReviewOn: false,
	deliveryRequiresReviewReason: reason,
});

async function requireReview(context: DeliveryContext, reviewedOn: Date, reason: string): Promise<void> {
	const { emailDocRef, document } = context;
	await admin.firestore().runTransaction(async (transaction) => {
		const job = (await transaction.get(emailDocRef)).data() as EmailJob | undefined;
		if (!job || job.deliveryState !== 'sending' || hasProviderAcceptance(job) ||
			job.deliveryAttemptCount !== document.deliveryAttemptCount ||
			job.deliveryAttemptEventId !== document.deliveryAttemptEventId) return;
		transaction.update(emailDocRef, {
			deliveryRequiresReviewOn: reviewedOn,
			deliveryRequiresReviewReason: reason,
			lastErrorMessage: reason,
			lastErrorDetails: false,
		});
	});
}

async function updateRegistrationStatus(
	{ registrationDocRef, document }: DeliveryContext,
	status: { sentOn: Date; queuedOn: Date } | { failedOn: Date },
	repair = false,
): Promise<void> {
	if (isCancellation(document)) return;
	const prefix = deliveryPrefix(document);
	await admin.firestore().runTransaction(async (transaction) => {
		const record = readRegistration(await transaction.get(registrationDocRef));
		if (repair && record?.[`${prefix}SentOn`]) return;
		if (getSupersededReason(document, record)) return;
		const updates = 'failedOn' in status
			? { [prefix + 'FailedOn']: status.failedOn }
			: deliveryTimestamps(prefix, status.queuedOn, status.sentOn);
		transaction.set(registrationDocRef, updates, { merge: true });
	});
}

async function syncSentQueue(
	context: DeliveryContext, sentOn: Date, queuedOn = requestedOn(context.document, sentOn),
	newAttempt = false,
): Promise<void> {
	try {
		await updateQueueDocument(context, {
			...clearedErrors, ...clearedReview,
			deliveryState: 'sent',
			...(newAttempt ? { deliveryAttemptedOn: sentOn } : {}),
			deliveryProviderAcceptedOn: context.document.deliveryProviderAcceptedOn ?? sentOn,
			deliveryProviderMessageId: context.document.deliveryProviderMessageId ?? false,
			deliveryCompletedOn: sentOn,
			queuedOn,
			deliveryRequestedOn: queuedOn,
		});
	} catch (error) {
		// A vanished queue does not invalidate an already accepted send.
		if (!(error instanceof QueueDocumentMissingError)) throw error;
	}
}

async function canSkipDelivery(context: DeliveryContext, eventId: string): Promise<boolean> {
	const { document: job, registration } = context;
	const state = job.deliveryState;
	// Suppressed and simulated deliveries never replay when sending is restored.
	if (state === 'simulated' || state === 'suppressed') return true;
	const now = new Date();
	const reason = getSupersededReason(job, registration);
	if (reason) {
		await updateQueueDocument(context, superseded(reason, new Date()));
		return true;
	}

	const priorSend = legacyRegistrationSentOn(job, registration);
	if (priorSend) {
		await syncSentQueue(context, normalizeDateTime(priorSend));
		return true;
	}

	const accepted = hasProviderAcceptance(job);
	if (accepted || state === 'sent') {
		const completed = job.deliveryCompletedOn ?? job.deliveryProviderAcceptedOn;
		const sentOn = completed ? normalizeDateTime(completed) : now;
		const queuedOn = requestedOn(job, sentOn);
		if (state !== 'sent') await syncSentQueue(context, sentOn, queuedOn);
		await updateRegistrationStatus(context, { queuedOn, sentOn }, true);
		return true;
	}

	if (state === 'sending') {
		if (job.deliveryAttemptEventId === eventId) {
			await requireReview(context, now,
				'A retry attempted to reuse an in-flight SES delivery claim; automatic resend was skipped to avoid duplicate email delivery.',
			);
		} else if (!job.deliveryAttemptedOn || now.getTime() - normalizeDateTime(job.deliveryAttemptedOn).getTime() >= SENDING_LEASE_MS) {
			await requireReview(context, now, UNCERTAIN);
		}
		return true;
	}

	const ready = canPrepare(job);
	if (!ready && state === 'preparing') {
		throw new Error('Email preparation is still reserved. Retry this event later.');
	}
	return !ready;
}

function resolveEmailPayload({ document, registrationUid: uid }: DeliveryContext): ResolvedEmailPayload | undefined {
	const { code, name, email, formattedDateTime, qrCodeStoragePath, templateKey } = document;
	if (!code || !name || !email || !formattedDateTime) {
		log.warn('Skipping incomplete queued registration email document', {
			uid, documentKeys: Object.keys(document).sort((left, right) => left.localeCompare(right)),
		});
		return undefined;
	}
	if (!isCancellation(document) && !qrCodeStoragePath) {
		log.warn('Skipping registration email without a QR image snapshot', { uid });
		return undefined;
	}
	return { uid, email, firstName: name, dateTime: formattedDateTime, code, qrCodeStoragePath, templateKey };
}

async function reserveEmailPreparation(context: DeliveryContext, attemptedOn: Date, eventId: string): Promise<boolean> {
	const { emailDocRef, registrationDocRef } = context;
	const claimed = await admin.firestore().runTransaction(async (transaction): Promise<EmailJob | undefined> => {
		const [snapshot, registration] = await Promise.all([
			transaction.get(emailDocRef), transaction.get(registrationDocRef),
		]);
		const job = snapshot.data() as EmailJob | undefined;
		if (!job) return;
		const reason = getSupersededReason(job, readRegistration(registration));
		if (reason) {
			transaction.update(emailDocRef, superseded(reason, attemptedOn));
			return;
		}
		if (hasProviderAcceptance(job) || !canPrepare(job)) return;
		const count = job.deliveryAttemptCount === undefined ? 0 : job.deliveryAttemptCount;
		const validCount = Number.isSafeInteger(count) && count >= 0;
		if (!validCount || count >= EMAIL_PREPARATION_MAX_ATTEMPTS) {
			transaction.update(emailDocRef, {
				deliveryState: 'failed',
				failedOn: attemptedOn,
				lastErrorMessage: validCount
					? 'Email preparation attempt budget exhausted.'
					: 'Email preparation attempt count is invalid. Targeted recovery is required.',
			});
			return;
		}
		const claim = {
			...job, ...pendingProvider, ...clearedReview,
			deliveryState: 'preparing',
			deliveryAttemptedOn: attemptedOn,
			deliveryAttemptEventId: eventId,
			deliveryAttemptCount: count + 1,
		} satisfies EmailJob;
		transaction.update(emailDocRef, claim);
		return claim;
	});
	if (!claimed) return false;
	context.document = claimed;
	return true;
}

async function updatePreparationClaim(
	{ emailDocRef, registrationDocRef, document }: DeliveryContext,
	updates: Record<string, unknown>,
): Promise<boolean> {
	return admin.firestore().runTransaction(async (transaction) => {
		const snapshot = await transaction.get(emailDocRef);
		if (!snapshot.exists) throw new QueueDocumentMissingError('The queued email was deleted.');
		const job = snapshot.data() as EmailJob;
		if (job.deliveryState !== 'preparing' || hasProviderAcceptance(job) ||
			job.deliveryAttemptCount !== document.deliveryAttemptCount ||
			job.deliveryAttemptEventId !== document.deliveryAttemptEventId) {
			return false;
		}
		// The appointment, recipient or request may have changed during rendering.
		if (updates['deliveryState'] === 'sending') {
			const registration = await transaction.get(registrationDocRef);
			const reason = getSupersededReason(job, registration.data() as Registration | undefined);
			if (reason) {
				transaction.update(emailDocRef, superseded(reason, new Date()));
				return false;
			}
		}
		transaction.update(emailDocRef, updates);
		return true;
	});
}

const transientCodes = new Set([
	'4', '8', '10', '14', 'unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted',
	'ECONNRESET', 'ETIMEDOUT',
]);

async function recordPreparationFailure(context: DeliveryContext, error: unknown): Promise<void> {
	if (error instanceof QueueDocumentMissingError) throw error;
	const retry = transientCodes.has(getErrorCode(error) ?? '') &&
		(context.document.deliveryAttemptCount ?? 0) < EMAIL_PREPARATION_MAX_ATTEMPTS;
	const retained = await updatePreparationClaim(context, {
		deliveryState: retry ? 'queued' : 'failed',
		failedOn: retry ? false : new Date(),
		lastErrorMessage: retry
			? 'Temporary email preparation failure; retry pending.'
			: 'Email preparation failed or exhausted its attempt budget. Targeted recovery is required.',
		lastErrorDetails: false,
	});
	if (retained && retry) throw error;
}

async function suppressDeliveryIfDisabled(context: DeliveryContext): Promise<boolean> {
	if (await isEmailSendingEnabled()) return false;
	await updateQueueDocument(context, {
		...clearedErrors,
		deliveryState: 'suppressed',
		deliverySuppressionReason: 'email-sending-disabled',
		deliveryCompletedOn: new Date(),
	});
	log.info('Queued email suppressed by the email sending control.');
	return true;
}

async function recordAcceptedDelivery(
	context: DeliveryContext, response: EmailDeliveryResponse, queuedOn: Date, acceptedOn: Date, sentOn: Date,
): Promise<void> {
	// Persist SES acceptance first so a retry can repair the status without another send.
	const acceptance = {
		...clearedErrors,
		deliveryState: 'accepted',
		deliveryAttemptedOn: acceptedOn,
		deliveryProviderAcceptedOn: acceptedOn,
		deliveryProviderMessageId: response.MessageId ?? false,
		queuedOn, deliveryRequestedOn: queuedOn,
	};
	try {
		try {
			await updateQueueDocument(context, acceptance);
		} catch (error) {
			if (error instanceof QueueDocumentMissingError) throw error;
			// A redelivery might have repaired the receipt after a lost acknowledgement.
			await admin.firestore().runTransaction(async (transaction) => {
				const ref = context.emailDocRef;
				const job = (await transaction.get(ref)).data() as EmailJob | undefined;
				if (job && job.deliveryState !== 'sent' && !hasProviderAcceptance(job))
					transaction.update(ref, acceptance);
			});
		}
	} catch (error) {
		if (!(error instanceof QueueDocumentMissingError)) throw error;
	}

	let queueError: unknown;
	try {
		await syncSentQueue(context, sentOn, queuedOn, true);
	} catch (error) {
		queueError = error;
	}
	// Try both status writes. Preserve the queue error if both fail.
	try {
		await updateRegistrationStatus(context, { queuedOn, sentOn });
	} catch (error) {
		throw queueError ?? error;
	}
	if (queueError) throw queueError;
}

async function recordSendFailure(context: DeliveryContext, queuedOn: Date, error: unknown): Promise<never> {
	const status = typeof error === 'object' && error !== null && '$metadata' in error
		? (error as EmailDeliveryResponse).$metadata?.httpStatusCode : undefined;
	const rejected = typeof status === 'number' && Number.isSafeInteger(status) &&
		status >= 400 && status < 500 && status !== 408;
	try {
		const failedOn = new Date();
		await updateQueueDocument(context, {
			deliveryState: 'failed',
			...(rejected ? {} : { deliveryRequiresReviewOn: failedOn, deliveryRequiresReviewReason: UNCERTAIN }),
			deliveryAttemptedOn: failedOn,
			failedOn,
			lastErrorMessage: error instanceof Error ? error.message : String(error),
			lastErrorDetails: serializeError(error),
			queuedOn, deliveryRequestedOn: queuedOn,
		});
		await updateRegistrationStatus(context, { failedOn });
	} catch (queueError) {
		// Deleting the queue must not hide the original provider/template failure.
		throw queueError instanceof QueueDocumentMissingError ? error : queueError;
	}
	throw error instanceof Error ? error : new Error('Failed to send queued registration email');
}

async function processRegistrationEmail(trigger: QueryDocumentSnapshot, eventId: string): Promise<void> {
	const context = await loadEmailTriggerContext(trigger);
	if (!context || await canSkipDelivery(context, eventId)) return;
	if (await suppressDeliveryIfDisabled(context)) return;
	const payload = resolveEmailPayload(context);
	if (!payload) {
		await updateQueueDocument(context, {
			deliveryState: 'failed',
			failedOn: new Date(),
			lastErrorMessage: 'Incomplete email payload. Targeted recovery is required.',
		});
		return;
	}

	const simulated = isEmailSink();
	const attemptedOn = new Date();
	const queuedOn = requestedOn(context.document, attemptedOn);
	if (!await reserveEmailPreparation(context, attemptedOn, eventId)) return;
	let message: RegistrationMessage;
	let client: ReturnType<typeof getEmailSendClient>;
	try {
		message = await prepareMessage(payload, context.document, simulated);
		// Rendering can outlive the cached permission. Check again at the send boundary.
		if (await suppressDeliveryIfDisabled(context)) return;
		if (simulated) {
			const receiptId = await recordSimulatedEmail('registration', message.sinkContent, trigger.id);
			await updateQueueDocument(context, {
				...message.metadata, ...clearedErrors,
				deliveryState: 'simulated',
				deliveryTransport: 'test-sink',
				deliveryCompletedOn: new Date(),
				deliverySinkReceiptId: receiptId,
			});
			return;
		}
		client = getEmailSendClient();
		const retained = await updatePreparationClaim(context, {
			...message.metadata, deliveryState: 'sending', deliveryAttemptedOn: new Date(),
		});
		if (!retained) return;
	} catch (error) {
		return recordPreparationFailure(context, error);
	}

	const details = { uid: payload.uid, templateName: message.templateName, templateKey: payload.templateKey ?? null };
	let response: EmailDeliveryResponse | undefined;
	try {
		response = await message.send(client);
		const acceptedOn = new Date();
		context.document.deliveryState = 'accepted';
		context.document.deliveryProviderAcceptedOn = acceptedOn;
		context.document.deliveryProviderMessageId = response.MessageId;
		const sentOn = new Date();
		log.info('SES accepted queued registration email', {
			...details, providerMessageId: response.MessageId ?? null, httpStatusCode: response.$metadata?.httpStatusCode,
		});
		await recordAcceptedDelivery(context, response, queuedOn, acceptedOn, sentOn);
	} catch (error) {
		if (error instanceof QueueDocumentMissingError) throw error;
		log.error('Failed to send queued registration email', details, error);
		if (response) {
			throw error instanceof Error ? error :
				new Error('Failed to persist successful queued registration email delivery');
		}
		await recordSendFailure(context, queuedOn, error);
	}
}

export default async function sendRegistrationEmail(
	triggeredSnapshot: QueryDocumentSnapshot,
	{ eventTime, eventId }: EmailTriggerMetadata = {},
): Promise<void> {
	const age = typeof eventTime === 'string' ? Date.now() - Date.parse(eventTime) : Number.NaN;
	if (typeof eventId !== 'string' || !eventId.length || eventId.length > 512 ||
		!Number.isFinite(age) || age < 0 || age >= EMAIL_EVENT_MAX_AGE_MS) {
		log.warn('Email event stopped before dependency reads; targeted review is required.', {
			queueDocumentId: triggeredSnapshot.id,
			eventId: eventId ?? null,
			reason: Number.isFinite(age) ? 'event-age-budget' : 'invalid-event-metadata',
		});
		return;
	}
	try {
		await processRegistrationEmail(triggeredSnapshot, eventId);
	} catch (error) {
		if (!(error instanceof QueueDocumentMissingError)) throw error;
		log.info('Stopped processing a deleted queued email', { queueDocumentId: triggeredSnapshot.id });
	}
}
