import { createHash } from 'node:crypto';
import {
	FieldValue, type DocumentReference, type DocumentSnapshot, type Firestore, type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
	COLLECTION_SCHEMA, customerLanguageOrEnglish, type Child, type Registration,
	type ReviewMutationRequest, type ReviewMutationResult,
} from '../models';
import { PROGRAM_YEAR } from './runtime-config';
import { renderReviewEmail } from './registration-review-email';

export type ReviewActionInput = Omit<ReviewMutationRequest, 'child' | 'notification'> & {
	notification: { recipient: string; customMessage: string } | null;
	child?: { firstName: unknown; lastName: unknown; birthDate: unknown };
};

type ShopperRefs = Record<
	'registrationRef' | 'profileRef' | 'staffRef' | 'checkInRef' | 'accessRef' | 'removedRosterRef',
	DocumentReference
>;

export function reviewShopper(db: Firestore, id: string): ShopperRefs {
	const registrationRef = db.collection(COLLECTION_SCHEMA.registrations).doc(id);
	return {
		registrationRef,
		profileRef: db.collection(COLLECTION_SCHEMA.users).doc(id),
		staffRef: db.collection(COLLECTION_SCHEMA.staff).doc(id),
		checkInRef: db.collection(COLLECTION_SCHEMA.checkins).doc(id),
		accessRef: db.collection(COLLECTION_SCHEMA.shopperAccess).doc(id),
		removedRosterRef: registrationRef.collection('review').doc('roster'),
	};
}

export function registrationReviewRevision(snapshot: DocumentSnapshot): string {
	const time = snapshot.updateTime;
	return time ? time.seconds + ':' + time.nanoseconds : '';
}

export function requireReviewRevision(current: DocumentSnapshot, expected: string): void {
	if (registrationReviewRevision(current) !== expected) {
		throw new HttpsError('aborted', 'The registration changed. Refresh the case and review it again.');
	}
}

export function requireCaseMember(snapshot: DocumentSnapshot, id: string): void {
	const members: unknown = snapshot.get('registrations');
	if (!snapshot.exists || snapshot.get('season') !== PROGRAM_YEAR || !Array.isArray(members) || !members.includes(id)) {
		throw new HttpsError('not-found', 'Registration is not in this case.');
	}
}

export interface ReviewAudit {
	previousChild?: Child;
	childIndex?: number;
	priorRegistration?: { originalSubmittedOn: Date; previousDateTimeSlot: NonNullable<Registration['dateTimeSlot']> };
}

export interface ReviewDelivery {
	cancellationLogId?: string;
	operationId?: string;
	qrcode?: string;
}

interface ReviewOutcome {
	result: ReviewMutationResult;
	registration: Registration;
	profile: DocumentSnapshot;
	waitingForShopper?: boolean;
	audit?: ReviewAudit;
	delivery?: ReviewDelivery;
}

interface ReviewAction extends ShopperRefs {
	caseRef: DocumentReference;
	receiptRef: DocumentReference;
	digest: string;
	record(tx: Transaction, outcome: ReviewOutcome): void;
}

/** Keep the receipt, history entry and optional delivery in the same transaction as the action. */
export function reviewAction(
	db: Firestore, actorUid: string, input: ReviewActionInput, now: Date,
): ReviewAction {
	const { caseId, registrationId, mutationId, action, notification, reason } = input;
	if (actorUid === registrationId) throw new HttpsError('permission-denied', 'Select a shopper account.');
	const caseRef = db.doc('registrationReviewSeasons/' + PROGRAM_YEAR + '/cases/' + caseId);
	const receiptRef = caseRef.collection('actions').doc(mutationId);
	const digest = createHash('sha256').update(JSON.stringify([actorUid, input])).digest('hex');
	const event = { type: 'action-taken', at: now.toISOString(), actorUid, action, registrationId };
	return {
		...reviewShopper(db, registrationId), caseRef, receiptRef, digest,
		record(tx, { result, registration, profile, waitingForShopper, audit, delivery }): void {
			tx.create(receiptRef, { digest, result, actorUid, action, registrationId, at: now, reason, ...audit });
			tx.update(caseRef, {
				lastActionAt: event.at,
				history: FieldValue.arrayUnion(event),
				...(waitingForShopper ? { status: 'pending-shopper-response', hasOpenStatus: true } : {}),
			});
			if (!notification) return;
			const language = customerLanguageOrEnglish(registration.preferredLanguage ?? profile.get('preferredLanguage'));
			const { replyTo, subject, text, html } = renderReviewEmail(
				action, language, registration.firstName ?? '', notification.customMessage,
			);
			tx.create(receiptRef.collection('email').doc('delivery'), {
				recipient: notification.recipient, replyTo, subject, text, html, queuedOn: now,
				state: 'queued', caseId, registrationId, action, ...delivery,
			});
		},
	};
}
