import { AsyncParser } from '@json2csv/node';
import type { DeleteUsersResult } from 'firebase-admin/auth';
import {
	EXPORT_RETENTION_MS, RESET_COLLECTIONS, isSeasonRestricted, marketingAudience,
	operationQueue, operationRef, registeredAudience, releaseLock, type StoredOperation,
} from './ownerOperationStore';
import {
	COLLECTION_SCHEMA,
	type CheckIn, type CheckInStats,
	type OwnerOperationCounts,
	type OwnerOperationResult,
	type OwnerScheduleSlotInput,
} from '../models';
import admin from '../firebase-admin';
import { createFunctionLogger } from '../utility/observability';
import { FIRESTORE_BACKUP_BUCKET } from '../utility/runtime-config';
import { checkInHour, countVisit } from '../utility/checkin-stats';
import {
	assertRecentMarketingExport,
	isOwnerOperationSeasonOpen,
} from './ownerOperations';
import { customerAuthUserBatches } from './ownerOperationAuthUsers';

const log = createFunctionLogger('ownerOperationWorker');
const BACKUP_WAIT_LIMIT_MS = 60 * 60 * 1000;
// Firebase Auth permits one batch deletion request per second.
// https://firebase.google.com/docs/auth/limits#account_creation_and_deletion_limits
const AUTH_DELETE_INTERVAL_MS = 1100;
const AUTH_DELETE_MAX_ATTEMPTS = 5;
const QR_PAGE_SIZE = 250;
const REPAIR_PAGE_SIZE = 250;
const QR_DELETE_CONCURRENCY = 10;

class BackupWaitExpiredError extends Error {}

// The SDK's long-running operation client expects a serializable protobuf request.
class BackupStatusRequest {
	constructor(public readonly name: string) {}
	public toJSON(): { name: string } {
		return { name: this.name };
	}
}

type WorkerOperation = Omit<StoredOperation, 'updatedAt'>;

type WorkerResult = OwnerOperationResult & {
	exportPath?: string;
	deferred?: boolean;
};

type CheckInRecord = Pick<CheckIn, 'customerId' | 'registrationCode'> & {
	checkInDateTime?: admin.firestore.Timestamp | Date;
	stats?: Partial<CheckInStats>;
};

const updateOperation = async (
	operationId: string,
	update: Record<string, unknown>,
): Promise<void> => {
	await operationRef(operationId).set(
		{ ...update, updatedAt: new Date() },
		{ merge: true },
	);
};

const enqueueContinuation = (operationId: string): Promise<void> =>
	operationQueue().enqueue({ operationId }, { scheduleDelaySeconds: 30 });

const requireOperationDate = (
	value: admin.firestore.Timestamp | Date | undefined,
	field: string,
): Date => {
	const date = value instanceof Date ? value : value?.toDate?.();
	if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
		throw new Error(`Owner operation has an invalid ${field}.`);
	}
	return date;
};

const assertBackupWaitWithinLimit = (operation: WorkerOperation): void => {
	const createdAt = requireOperationDate(operation.createdAt, 'createdAt');
	if (Date.now() - createdAt.getTime() >= BACKUP_WAIT_LIMIT_MS) {
		throw new BackupWaitExpiredError(
			'Backup wait exceeded one hour. The reset stopped before deletion; the Firestore export may still finish.',
		);
	}
};

const executeReminderQueue = async (
	operation: WorkerOperation,
): Promise<OwnerOperationResult> => {
	const result = await (
		await import('./queueReminderEmails')
	).default(operation.programYear as number);
	return {
		message: 'Reminder email queue run completed.',
		queued: result.success,
		skipped: Math.max(
			0,
			(operation.counts['eligibleRegistrations'] ?? 0) -
				result.success -
				result.failed,
		),
		failed: result.failed,
	};
};

const cleanupExpiredExports = async (): Promise<void> => {
	const [files] = await admin
		.storage()
		.bucket()
		.getFiles({ prefix: 'owner-exports/' });
	const cutoff = Date.now() - EXPORT_RETENTION_MS;
	await Promise.all(
		files.map(async (file) => {
			const [metadata] = await file.getMetadata();
			const created = Date.parse(metadata.timeCreated ?? '');
			if (Number.isFinite(created) && created < cutoff) {
				await file.delete({ ignoreNotFound: true });
			}
		}),
	);
};

const executeExport = async (
	operationId: string,
	operation: WorkerOperation,
): Promise<OwnerOperationResult & { exportPath: string }> => {
	const isMarketing = operation.operation === 'export-marketing-emails';
	const rows = isMarketing
		? (await marketingAudience().get()).docs.map((doc) => doc.data())
		: await registeredAudience(operation.programYear as number);
	const parser = new AsyncParser({
		fields: ['emailAddress', 'firstName', 'lastName', 'zipCode'],
	});
	const output = await parser.parse(rows).promise();
	const prefix = isMarketing ? 'marketing' : 'registered';
	const exportPath = `owner-exports/${prefix}/${operationId}.csv`;
	await admin
		.storage()
		.bucket()
		.file(exportPath)
		.save(output, {
			contentType: 'text/csv; charset=utf-8',
			resumable: false,
			metadata: {
				cacheControl: 'private, no-store',
				metadata: {
					expiresAt: new Date(
						Date.now() + EXPORT_RETENTION_MS,
					).toISOString(),
				},
			},
		});
	await cleanupExpiredExports();
	return {
		message: `Created ${rows.length} row export.`,
		rows: rows.length,
		exportAvailable: true,
		exportPath,
	};
};

// Closing a BulkWriter waits for pending requests, but each write reports its own failure.
// Drain the whole group before the worker reports success or releases the operation lock.
async function finishGroup(requests: Promise<unknown>[]): Promise<void> {
	const failure = (await Promise.allSettled(requests)).find((result) => result.status === 'rejected');
	if (failure) throw failure.reason;
}

const checkIns = async (): Promise<admin.firestore.QueryDocumentSnapshot[]> =>
	(await admin.firestore().collection(COLLECTION_SCHEMA.checkins).get()).docs;

async function executeRepairCheckInFlags(): Promise<OwnerOperationResult> {
	const db = admin.firestore();
	const registrations = db.collection(COLLECTION_SCHEMA.registrations);
	const customers = new Set<string>();
	for (const doc of await checkIns()) {
		const uid = (doc.data() as CheckInRecord).customerId ?? doc.id;
		if (uid && uid !== 'onsite') customers.add(uid);
	}

	const refs = Array.from(customers, (uid) => registrations.doc(uid));
	const missing: admin.firestore.DocumentReference[] = [];
	for (let start = 0; start < refs.length; start += REPAIR_PAGE_SIZE) {
		const page = refs.slice(start, start + REPAIR_PAGE_SIZE);
		const snapshots = await db.getAll(...page, { fieldMask: ['hasCheckedIn'] });
		snapshots.forEach((snapshot, index) => {
			if (snapshot.exists && snapshot.data()?.['hasCheckedIn'] !== true) missing.push(page[index]);
		});
	}

	const writer = db.bulkWriter();
	const writes = missing.map((ref) => writer.set(ref, { hasCheckedIn: true }, { merge: true }));
	await finishGroup([...writes, writer.close()]);
	const repaired = missing.length;
	return { message: `Repaired ${repaired} registration check-in flags.`, repaired };
}

async function executeRebuildCheckInStats(programYear: number): Promise<OwnerOperationResult> {
	const db = admin.firestore();
	const buckets = new Map<string, ReturnType<typeof countVisit>>();
	const selected: admin.firestore.DocumentReference[] = [];
	for (const doc of await checkIns()) {
		const checkin = doc.data() as CheckInRecord;
		const date = checkin.checkInDateTime;
		if (!date) continue;
		const local = checkInHour(date instanceof Date ? date : date.toDate());
		if (local.year !== programYear) continue;
		selected.push(doc.ref);
		const key = `${local.dateKey}-${local.hour}`;
		buckets.set(key, countVisit(local, checkin, buckets.get(key)));
	}

	const ref = db.collection(COLLECTION_SCHEMA.stats).doc(`checkin-${programYear}`);
	const dateTimeCount = Array.from(buckets.values()).sort(
		(left, right) => left.dateKey.localeCompare(right.dateKey) || left.hour - right.hour,
	);
	const writer = db.bulkWriter();
	const writes = selected.map((visit) => writer.set(visit, { inStats: true }, { merge: true }));
	writes.push(writer.set(ref, { lastUpdated: new Date(), dateTimeCount }, { merge: false }));
	await finishGroup([...writes, writer.close()]);
	const records = selected.length;
	return { message: `Rebuilt check-in statistics from ${records} records.`, records };
}

async function executeScheduleInitialization(slots: OwnerScheduleSlotInput[]): Promise<OwnerOperationResult> {
	const db = admin.firestore();
	const schedules = db.collection(COLLECTION_SCHEMA.dateTimeSlots);
	const refs = slots.map((slot) => schedules.doc(`${slot.programYear}-${slot.dateTime.replaceAll(/[^0-9]/g, '')}`));
	const snapshots = await db.getAll(...refs);
	const writer = db.bulkWriter();
	const writes = snapshots.flatMap((snapshot, index) => {
		if (snapshot.exists) return [];
		const { programYear, dateTime, maxSlots, enabled } = slots[index];
		return [writer.create(refs[index], {
			programYear, dateTime: new Date(dateTime), maxSlots, enabled, slotsReserved: 0, lastUpdated: new Date(),
		})];
	});
	await finishGroup([...writes, writer.close()]);
	const created = writes.length;
	const skipped = slots.length - created;
	return { message: `Created ${created} schedules and skipped ${skipped} existing schedules.`, created, skipped };
}

const deleteAuthBatch = async (users: string[]): Promise<DeleteUsersResult> => {
	for (let attempt = 0; ; attempt++) {
		// Wait before the first request too, including after a worker redelivery.
		await new Promise<void>((resolve) =>
			setTimeout(resolve, AUTH_DELETE_INTERVAL_MS * 2 ** attempt),
		);
		try {
			return await admin.auth().deleteUsers(users);
		} catch (error) {
			const code = (error as { code?: string } | null)?.code;
			if (
				(code !== 'auth/quota-exceeded' &&
					code !== 'auth/too-many-requests') ||
				attempt + 1 >= AUTH_DELETE_MAX_ATTEMPTS
			) {
				throw error;
			}
		}
	}
};

const deleteCustomerAuthUsers = async (
	operationId: string,
	progress: OwnerOperationCounts,
): Promise<void> => {
	for await (const users of customerAuthUserBatches()) {
		const result = await deleteAuthBatch(users);
		progress['deletedAuthUsers'] =
			(progress['deletedAuthUsers'] ?? 0) + result.successCount;
		await updateOperation(operationId, { stage: 'purging-auth', progress });
		if (result.failureCount > 0) {
			throw new Error(
				`Failed to delete ${result.failureCount} customer Auth users.`,
			);
		}
	}
};

const deleteRegistrationQrs = async (): Promise<void> => {
	const bucket = admin.storage().bucket();
	let pageToken: string | undefined;
	do {
		const [files, nextQuery] = await bucket.getFiles({
			prefix: 'registrations/',
			fields: 'items(name),nextPageToken',
			autoPaginate: false,
			maxResults: QR_PAGE_SIZE,
			...(pageToken ? { pageToken } : {}),
		});
		for (let offset = 0; offset < files.length; offset += QR_DELETE_CONCURRENCY) {
			const group = files.slice(offset, offset + QR_DELETE_CONCURRENCY);
			await finishGroup(group.map((file) => bucket.file(file.name).delete({ ignoreNotFound: true })));
		}
		pageToken = nextQuery?.pageToken;
	} while (pageToken);
};

export const executeYearlyReset = async (
	operationId: string,
	operation: WorkerOperation,
): Promise<WorkerResult> => {
	const backupLocation =
		operation.backupLocation ??
		`${FIRESTORE_BACKUP_BUCKET.replace(
			/\/$/,
			'',
		)}/yearly-reset/${operation.programYear}/${operationId}`;
	if (operation.purgeStartedAt !== undefined) {
		// A retry must finish an existing purge, even after the backup deadline.
		requireOperationDate(operation.purgeStartedAt, 'purgeStartedAt');
		if (!operation.backupOperationName) {
			throw new Error(
				'A started purge is missing its backup operation name.',
			);
		}
	} else {
		assertBackupWaitWithinLimit(operation);
		const client = new admin.firestore.v1.FirestoreAdminClient();
		const databaseName = client.databasePath(
			operation.projectId,
			'(default)',
		);
		if (!operation.backupOperationName) {
			await updateOperation(operationId, {
				status: 'backing-up',
				stage: 'starting-backup',
				backupLocation,
			});
			const [backupOperation] = await client.exportDocuments({
				name: databaseName,
				outputUriPrefix: backupLocation,
				collectionIds: [],
			});
			if (!backupOperation.name) {
				throw new Error(
					'Firestore did not return a backup operation name.',
				);
			}
			// Save the external handle even when the export request crosses the deadline.
			await updateOperation(operationId, {
				backupOperationName: backupOperation.name,
				stage: 'waiting-for-backup',
			});
			assertBackupWaitWithinLimit(operation);
			await enqueueContinuation(operationId);
			return { message: 'Firestore backup started.', deferred: true };
		}

		const [backupOperation] = await client.operationsClient.getOperation(
			new BackupStatusRequest(operation.backupOperationName),
		);
		if (backupOperation.error) {
			throw new Error(
				`Firestore backup failed: ${backupOperation.error.message ?? 'unknown error'}`,
			);
		}
		assertBackupWaitWithinLimit(operation);
		if (!backupOperation.done) {
			await updateOperation(operationId, {
				status: 'backing-up',
				stage: 'waiting-for-backup',
			});
			assertBackupWaitWithinLimit(operation);
			await enqueueContinuation(operationId);
			return {
				message: 'Firestore backup is still running.',
				deferred: true,
			};
		}

		// Persist before any deletion; stage/progress alone cannot identify a partial purge.
		await updateOperation(operationId, {
			status: 'running',
			stage: 'purging-firestore',
			purgeStartedAt: new Date(),
		});
	}
	const progress: OwnerOperationCounts = { ...(operation.progress ?? {}) };
	for (const collection of Object.values(RESET_COLLECTIONS)) {
		const stageKey = `firestore:${collection}`;
		if (progress[stageKey] === 1) continue;
		await admin
			.firestore()
			.recursiveDelete(admin.firestore().collection(collection));
		progress[stageKey] = 1;
		await updateOperation(operationId, {
			stage: `purged-${collection}`,
			progress,
		});
	}
	if (progress['authComplete'] !== 1) {
		await deleteCustomerAuthUsers(operationId, progress);
		progress['authComplete'] = 1;
	}
	await updateOperation(operationId, {
		stage: 'purging-registration-qrs',
		progress,
	});
	if (progress['qrComplete'] !== 1) {
		await deleteRegistrationQrs();
		progress['qrComplete'] = 1;
		await updateOperation(operationId, { progress });
	}
	return {
		message: 'Yearly reset completed after a verified Firestore backup.',
		deletedAuthUsers: progress['deletedAuthUsers'] ?? 0,
		backupLocation,
	};
};

const executeOperation = async (
	operationId: string,
	operation: WorkerOperation,
): Promise<WorkerResult> => {
	switch (operation.operation) {
		case 'queue-reminder-emails':
			return executeReminderQueue(operation);
		case 'export-marketing-emails':
		case 'export-registered-emails':
			return executeExport(operationId, operation);
		case 'repair-checkin-flags':
			return executeRepairCheckInFlags();
		case 'rebuild-checkin-stats':
			return executeRebuildCheckInStats(operation.programYear as number);
		case 'initialize-schedule':
			return executeScheduleInitialization(operation.slots ?? []);
		case 'yearly-reset':
			return executeYearlyReset(operationId, operation);
	}
};

export default async function ownerOperationWorker(request: {
	data: { operationId: string };
}): Promise<void> {
	const operationId = request.data.operationId;
	const snapshot = await operationRef(operationId).get();
	if (!snapshot.exists) {
		throw new Error(`Owner operation ${operationId} does not exist.`);
	}
	const operation = snapshot.data() as WorkerOperation;
	if (
		operation.status === 'succeeded' ||
		(operation.status === 'failed' && operation.stage === 'backup-timeout')
	) {
		await releaseLock(operation.operation, operationId);
		return;
	}
	let shouldReleaseLock = true;
	try {
		if (isSeasonRestricted(operation.operation) && !isOwnerOperationSeasonOpen()) {
			throw new Error(
				'The owner-operation execution window closed before work began.',
			);
		}
		if (operation.operation === 'yearly-reset') {
			await assertRecentMarketingExport();
		}
		await updateOperation(operationId, {
			status: 'running',
			stage: 'running',
		});
		const result = await executeOperation(operationId, operation);
		const { exportPath, deferred, ...publicResult } = result;
		if (deferred) {
			shouldReleaseLock = false;
			return;
		}
		await updateOperation(operationId, {
			status: 'succeeded',
			stage: 'completed',
			result: publicResult,
			...(exportPath ? { exportPath } : {}),
			completedAt: new Date(),
		});
		log.info('Owner operation completed', {
			operationId,
			operation: operation.operation,
		});
	} catch (error) {
		const backupTimedOut = error instanceof BackupWaitExpiredError;
		log.error(
			'Owner operation failed',
			{ operationId, operation: operation.operation },
			error,
		);
		await updateOperation(operationId, {
			status: 'failed',
			stage: backupTimedOut ? 'backup-timeout' : 'failed',
			errorMessage:
				error instanceof Error
					? error.message
					: 'Owner operation failed.',
			completedAt: new Date(),
		});
		if (!backupTimedOut) throw error;
	} finally {
		if (shouldReleaseLock) {
			await releaseLock(operation.operation, operationId);
		}
	}
}
