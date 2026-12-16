import { getFunctions, type TaskQueue } from 'firebase-admin/functions';
import type { DocumentReference, Query, Timestamp } from 'firebase-admin/firestore';
import { COLLECTION_SCHEMA, type OwnerOperation, type OwnerOperationType, type OwnerScheduleSlotInput } from '../models';
import admin from '../firebase-admin';
import { FUNCTION_REGION } from '../utility/function-region';

export const EXPORT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export interface StoredOperation extends Omit<OwnerOperation, 'id' | 'createdAt' | 'updatedAt' | 'completedAt'> {
	slots?: OwnerScheduleSlotInput[];
	createdAt: Date | Timestamp;
	updatedAt: Date | Timestamp;
	completedAt?: Date | Timestamp;
	purgeStartedAt?: Date | Timestamp;
	exportPath?: string;
}

// Preview counts and resumable purge stages must cover the same collections in worker order.
export const RESET_COLLECTIONS = {
	waitingListCampaigns: COLLECTION_SCHEMA.waitingListCampaigns,
	users: COLLECTION_SCHEMA.users,
	registrations: COLLECTION_SCHEMA.registrations,
	registrationSearchIndex: COLLECTION_SCHEMA.registrationSearchIndex,
	children: COLLECTION_SCHEMA.children,
	checkins: COLLECTION_SCHEMA.checkins,
	cancellations: COLLECTION_SCHEMA.cancellations,
	registrationScanAttempts: COLLECTION_SCHEMA.registrationScanAttempts,
	shopperAccess: COLLECTION_SCHEMA.shopperAccess,
	registrationScanRiskSummaries: COLLECTION_SCHEMA.registrationScanRiskSummaries,
	editedRegistrations: COLLECTION_SCHEMA.editedRegistrations,
	onSiteRegistrations: COLLECTION_SCHEMA.onSiteRegistrations,
	emailQueue: COLLECTION_SCHEMA.tmpRegistrationEmails,
	dateTimeSlots: COLLECTION_SCHEMA.dateTimeSlots,
} as const;

export const isSeasonRestricted = (operation: OwnerOperationType): boolean =>
	operation === 'yearly-reset' || operation === 'rebuild-checkin-stats';

export const operationRef = (id: string): DocumentReference =>
	admin.firestore().collection(COLLECTION_SCHEMA.ownerOperations).doc(id);

export async function updateOperation(id: string, update: Partial<StoredOperation>): Promise<void> {
	await operationRef(id).set({ ...update, updatedAt: new Date() }, { merge: true });
}

export async function failOperation(id: string, stage: string, errorMessage: string): Promise<void> {
	await updateOperation(id, { status: 'failed', stage, errorMessage, completedAt: new Date() });
}

export const operationQueue = (): TaskQueue<{ operationId: string }> =>
	getFunctions(admin.app()).taskQueue<{ operationId: string }>(
		`locations/${FUNCTION_REGION}/functions/ownerOperationWorker`,
	);

export async function releaseLock(operation: OwnerOperationType, operationId: string): Promise<void> {
	const db = admin.firestore();
	const ref = db.collection(COLLECTION_SCHEMA.ownerOperationLocks).doc(operation);
	await db.runTransaction(async (transaction) => {
		const lock = await transaction.get(ref);
		if (lock.exists && lock.data()?.['operationId'] === operationId) {
			await transaction.delete(ref);
		}
	});
}

export const marketingAudience = (): Query =>
	admin.firestore().collection(COLLECTION_SCHEMA.users).where('newsletter', '==', true);

export async function registeredAudience(programYear: number): Promise<Record<string, unknown>[]> {
	const snapshot = await admin.firestore().collection(COLLECTION_SCHEMA.registrations)
		.where('programYear', '==', programYear).get();
	return snapshot.docs.map((doc) => doc.data()).filter((record) => Boolean(record['registrationSubmittedOn']));
}
