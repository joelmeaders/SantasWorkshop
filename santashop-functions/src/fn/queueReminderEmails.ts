import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, EMAIL_TEMPLATE_KEYS, type Registration } from '../models';
import { appointmentEmail, qrReady } from '../utility/registration-documents';
import { createFunctionLogger } from '../utility/observability';

const log = createFunctionLogger('queueReminderEmails');

interface ReminderQueueResult {
	success: number;
	failed: number;
}

function eligible(record: Registration): boolean {
	return Boolean(record.registrationSubmittedOn && !record.cancelledOn
		&& !record.eventReminderSentOn && !record.eventReminderQueuedOn && qrReady(record));
}

// Preview and execution use durable event-reminder evidence. Legacy confirmation
// flags cannot consume the event-reminder allowance.
export async function loadReminderCandidates(programYear: number): Promise<Registration[]> {
	const db = admin.firestore();
	const [registrations, reminders] = await Promise.all([
		db.collection(COLLECTION_SCHEMA.registrations).where('programYear', '==', programYear).get(),
		db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).where('templateKey', '==', EMAIL_TEMPLATE_KEYS.eventReminder).get(),
	]);
	const previous = new Set(reminders.docs.map((doc) => doc.data()['registrationUid'] ?? doc.id));
	return registrations.docs.flatMap((doc) => {
		const record = doc.data() as Registration;
		if (record.uid && record.uid !== doc.id) return [];
		return eligible(record) && !previous.has(doc.id) ? [record] : [];
	});
}

// Both the reservation and the failure marker must still belong to the same shopper and season.
async function currentCandidate(
	transaction: Transaction, ref: DocumentReference, programYear: number,
): Promise<Registration | undefined> {
	const record = (await transaction.get(ref)).data() as Registration | undefined;
	return record?.uid === ref.id && record.programYear === programYear && eligible(record) ? record : undefined;
}

async function queueReminder(ref: DocumentReference, year: number): Promise<boolean> {
	const db = admin.firestore();
	const emailRef = db.collection(COLLECTION_SCHEMA.tmpRegistrationEmails).doc();
	return db.runTransaction(async (transaction) => {
		const record = await currentCandidate(transaction, ref, year);
		if (!record) return false;
		const slot = record.dateTimeSlot;
		if (!slot?.dateTime) throw new Error('Registration appointment date/time is unavailable.');
		const email = appointmentEmail(ref.id, record, { id: slot.id, dateTime: slot.dateTime }, new Date(), 'scheduled-reminder');
		transaction.create(emailRef, email);
		transaction.set(ref, { eventReminderQueuedOn: email.queuedOn, eventReminderFailedOn: false }, { merge: true });
		return true;
	});
}

async function recordFailure(ref: DocumentReference, year: number): Promise<void> {
	await admin.firestore().runTransaction(async (transaction) => {
		if (await currentCandidate(transaction, ref, year)) {
			transaction.set(ref, { eventReminderFailedOn: new Date() }, { merge: true });
		}
	});
}

export default async function queueReminderEmails(programYear: number): Promise<ReminderQueueResult> {
	const candidates = await loadReminderCandidates(programYear).catch((error: unknown) => {
		log.error('Failed to queue reminder emails', undefined, error);
		throw new Error(`Failed to queue reminder emails: ${error}`, { cause: error });
	});
	let success = 0;
	let failed = 0;
	for (const { uid } of candidates) {
		if (!uid) {
			failed++;
			continue;
		}
		const ref = admin.firestore().doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
		try {
			if (await queueReminder(ref, programYear)) success++;
		} catch (error) {
			failed++;
			log.error('Failed to queue reminder email', { uid }, error);
			await recordFailure(ref, programYear).catch((cause: unknown) => {
				log.error('Failed to record reminder queue failure', { uid }, cause);
			});
		}
	}
	log.info('Processed reminder email queue run', {
		candidateCount: candidates.length, successCount: success, failedCount: failed,
	});
	return { success, failed };
}
