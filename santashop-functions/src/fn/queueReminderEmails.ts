import admin from '../firebase-admin';
import type { DocumentReference } from 'firebase-admin/firestore';
import {
	COLLECTION_SCHEMA,
	EMAIL_TEMPLATE_KEYS,
	type Registration,
} from '../models';
import { appointmentEmail, qrReady } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';

const log = createFunctionLogger('queueReminderEmails');

interface ReminderQueueResult {
	success: number;
	failed: number;
}

function shouldQueueReminderEmail(registration: Registration): boolean {
	return Boolean(registration.registrationSubmittedOn && !registration.cancelledOn
		&& !registration.eventReminderSentOn && !registration.eventReminderQueuedOn && qrReady(registration));
}

// Both preview and execution use durable event-reminder evidence. Old confirmation
// flags are ambiguous, so they cannot consume the event-reminder allowance.
export async function loadReminderCandidates(
	programYear: number,
): Promise<Registration[]> {
	const db = admin.firestore();
	const [registrations, reminders] = await Promise.all([
		db
			.collection(COLLECTION_SCHEMA.registrations)
			.where('programYear', '==', programYear)
			.get(),
		db
			.collection(COLLECTION_SCHEMA.tmpRegistrationEmails)
			.where('templateKey', '==', EMAIL_TEMPLATE_KEYS.eventReminder)
			.get(),
	]);
	const previousRecipients = new Set(
		reminders.docs.map((doc) => doc.data()['registrationUid'] ?? doc.id),
	);
	return registrations.docs
		.map((doc) => doc.data() as Registration)
		.filter(
			(record) =>
				shouldQueueReminderEmail(record) &&
				!previousRecipients.has(record.uid),
		);
}

export default async function queueReminderEmails(
	programYear: number,
): Promise<ReminderQueueResult> {
	try {
		const registrations = await loadReminderCandidates(programYear);

		const result = await queueReminderEmailRecords(registrations);
		log.info('Processed reminder email queue run', {
			candidateCount: registrations.length,
			successCount: result.success,
			failedCount: result.failed,
		});

		return result;
	} catch (err) {
		log.error('Failed to queue reminder emails', undefined, err);
		throw new Error(`Failed to queue reminder emails: ${err}`, {
			cause: err,
		});
	}
}

async function queueReminderEmailRecords(
	registrations: Registration[],
): Promise<ReminderQueueResult> {
	let success = 0;
	let failed = 0;

	for (const registration of registrations) {
		const uid = registration.uid;

		if (!uid) {
			failed++;
			continue;
		}

		try {
			const db = admin.firestore();
			const emailDocRef = db
				.collection(COLLECTION_SCHEMA.tmpRegistrationEmails)
				.doc();
			const registrationDocRef = db.doc(
				`${COLLECTION_SCHEMA.registrations}/${uid}`,
			);

			const wasQueued = await db.runTransaction(async (transaction) => {
				const registrationSnapshot =
					await transaction.get(registrationDocRef);
				const currentRegistration = registrationSnapshot.data() as
					Registration | undefined;

				if (
					!currentRegistration ||
					!shouldQueueReminderEmail(currentRegistration)
				) {
					return false;
				}
				const dateTimeSlot = currentRegistration.dateTimeSlot?.dateTime;
				if (!dateTimeSlot) {
					throw new Error(
						'Registration appointment date/time is unavailable.',
					);
				}
				const emailDoc = appointmentEmail(
					currentRegistration.uid ?? '', currentRegistration,
					{ id: currentRegistration.dateTimeSlot?.id, dateTime: dateTimeSlot },
					new Date(), 'scheduled-reminder',
				);
				transaction.create(emailDocRef, emailDoc);
				transaction.set(
					registrationDocRef,
					{
						eventReminderQueuedOn: emailDoc.queuedOn,
						eventReminderFailedOn: false,
					},
					{ merge: true },
				);

				return true;
			});

			if (!wasQueued) {
				continue;
			}

			success++;
		} catch (err) {
			const registrationDocRef = admin
				.firestore()
				.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
			await recordReminderQueueFailure(registrationDocRef).catch(
				(failureWriteError: unknown) => {
					log.error(
						'Failed to record reminder queue failure',
						{ uid },
						failureWriteError,
					);
				},
			);
			log.error('Failed to queue reminder email', { uid }, err);
			failed++;
			continue;
		}
	}

	return { success, failed };
}

async function recordReminderQueueFailure(
	registrationDocRef: DocumentReference,
): Promise<void> {
	await admin.firestore().runTransaction(async (transaction) => {
		const registrationSnapshot = await transaction.get(registrationDocRef);
		const registration = registrationSnapshot.data() as
			Registration | undefined;
		if (!registration || !shouldQueueReminderEmail(registration)) {
			return;
		}
		transaction.set(
			registrationDocRef,
			{ eventReminderFailedOn: new Date() },
			{ merge: true },
		);
	});
}
