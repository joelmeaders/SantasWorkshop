import { getFunctions, type TaskQueue } from 'firebase-admin/functions';
import type { DocumentReference, Query, Timestamp, Transaction } from 'firebase-admin/firestore';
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

function isTerminal(operation: StoredOperation): boolean {
	return operation.status === 'succeeded' || (operation.status === 'failed' &&
		(operation.stage === 'backup-timeout' || operation.stage === 'enqueue-failed'));
}

export function failOperation(id: string, stage: string, errorMessage: string): Promise<boolean> {
	const ref = operationRef(id);
	return admin.firestore().runTransaction(async (tx) => {
		const operation = (await tx.get(ref)).data() as StoredOperation | undefined;
		if (!operation) throw new Error(`Owner operation ${id} does not exist.`);
		// A write may have committed even when the worker receives an error.
		if (isTerminal(operation)) return false;
		const now = new Date();
		tx.set(ref, { status: 'failed', stage, errorMessage, completedAt: now, updatedAt: now }, { merge: true });
		return true;
	});
}

export const operationQueue = (): TaskQueue<{ operationId: string }> =>
	getFunctions(admin.app()).taskQueue<{ operationId: string }>(
		`locations/${FUNCTION_REGION}/functions/ownerOperationWorker`,
	);

const lockRef = (operation: OwnerOperationType): DocumentReference =>
	admin.firestore().collection(COLLECTION_SCHEMA.ownerOperationLocks).doc(operation);

async function releaseOwnedLock(tx: Transaction, operation: OwnerOperationType, id: string): Promise<void> {
	const ref = lockRef(operation);
	if ((await tx.get(ref)).data()?.['operationId'] === id) await tx.delete(ref);
}

export function releaseLock(operation: OwnerOperationType, id: string): Promise<void> {
	return admin.firestore().runTransaction((tx) => releaseOwnedLock(tx, operation, id));
}

// Enqueue can succeed even when its acknowledgement is lost. A worker that
// already claimed the operation must keep both its progress and its lock.
export function cancelQueuedOperation(id: string, errorMessage: string): Promise<boolean> {
	const ref = operationRef(id);
	return admin.firestore().runTransaction(async (tx) => {
		const operation = (await tx.get(ref)).data() as StoredOperation | undefined;
		if (!operation) throw new Error(`Owner operation ${id} does not exist.`);
		if (operation.status !== 'queued') return false;
		await releaseOwnedLock(tx, operation.operation, id);
		const now = new Date();
		tx.set(ref, { status: 'failed', stage: 'enqueue-failed', errorMessage, completedAt: now, updatedAt: now }, { merge: true });
		return true;
	});
}

export function claimOwnerOperation(id: string): Promise<StoredOperation | undefined> {
	const ref = operationRef(id);
	return admin.firestore().runTransaction(async (tx) => {
		const operation = (await tx.get(ref)).data() as StoredOperation | undefined;
		if (!operation) throw new Error(`Owner operation ${id} does not exist.`);
		if (isTerminal(operation)) {
			await releaseOwnedLock(tx, operation.operation, id);
			return undefined;
		}
		if (operation.operation === 'yearly-reset') {
			// Ordinary failures release the lock. A retry must compete with new starts.
			const lock = lockRef(operation.operation);
			const current = await tx.get(lock);
			if (current.exists && current.data()?.['operationId'] !== id)
				throw new Error('Another yearly reset owns the operation lock.');
			if (!current.exists) tx.create(lock, { operationId: id, createdAt: new Date() });
		}
		tx.set(ref, { status: 'running', stage: 'running', updatedAt: new Date() }, { merge: true });
		return operation;
	});
}

export const marketingAudience = (): Query =>
	admin.firestore().collection(COLLECTION_SCHEMA.users).where('newsletter', '==', true);

export async function registeredAudience(programYear: number): Promise<Record<string, unknown>[]> {
	const snapshot = await admin.firestore().collection(COLLECTION_SCHEMA.registrations)
		.where('programYear', '==', programYear).get();
	return snapshot.docs.map((doc) => doc.data()).filter((record) => Boolean(record['registrationSubmittedOn']));
}
