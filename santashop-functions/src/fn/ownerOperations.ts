import {
	EXPORT_RETENTION_MS, RESET_COLLECTIONS, isSeasonRestricted, marketingAudience,
	operationQueue, operationRef, registeredAudience, releaseLock, type StoredOperation,
} from './ownerOperationStore';
import {
	HttpsError,
	type CallableRequest,
} from 'firebase-functions/v2/https';
import {
	COLLECTION_SCHEMA,
	getZonedDateParts,
	type GetOwnerExportUrlResponse,
	type GetOwnerOperationRequest,
	OWNER_OPERATION_TYPES,
	ownerOperationNeedsYear,
	type OwnerOperation,
	type OwnerOperationCounts,
	type OwnerOperationType,
	type OwnerScheduleSlotInput,
	type PreviewOwnerOperationRequest,
	type PreviewOwnerOperationResponse,
	type StartOwnerOperationRequest,
	type StartOwnerOperationResponse,
} from '../models';
import admin from '../firebase-admin';
import {
	requireOwner,
	requireRecentAuthentication,
} from '../utility/capabilities';
import { requireObject } from '../utility/callable-validation';
import { createFunctionLogger } from '../utility/observability';
import { SHOP_TIME_ZONE } from '../utility/runtime-config';
import { customerAuthUserBatches } from './ownerOperationAuthUsers';
import { loadReminderCandidates } from './queueReminderEmails';

const PREVIEW_TTL_MS = 10 * 60 * 1000;
const EXPORT_URL_TTL_MS = 15 * 60 * 1000;
const MAX_SCHEDULE_SLOTS = 250;
const EXPORT_CHECK_PAGE_SIZE = 100;
const log = createFunctionLogger('ownerOperations');

interface StoredPreview extends Omit<PreviewOwnerOperationResponse, 'previewId' | 'expiresAt'> {
	actorUid: string;
	slots?: OwnerScheduleSlotInput[];
	expiresAt: Date | admin.firestore.Timestamp;
	consumedAt?: Date | admin.firestore.Timestamp;
}

const projectId = (): string => {
	const value =
		admin.app().options.projectId ??
		process.env['GCLOUD_PROJECT'] ??
		process.env['GCP_PROJECT'];
	if (!value) {
		throw new HttpsError(
			'internal',
			'Unable to determine the Firebase project.',
		);
	}
	return value;
};

export const isOwnerOperationSeasonOpen = (now = new Date()): boolean => {
	const { month, day } = getZonedDateParts(now, SHOP_TIME_ZONE);
	return month < 10 || (month === 10 && day <= 15);
};

const assertSeasonOpen = (operation: OwnerOperationType, now: Date): void => {
	if (isSeasonRestricted(operation) && !isOwnerOperationSeasonOpen(now)) {
		throw new HttpsError(
			'failed-precondition',
			'This operation is available only from January 1 through October 15.',
		);
	}
};

function requireProgramYear(operation: OwnerOperationType, value: unknown, now: Date): number | undefined {
	if (!ownerOperationNeedsYear(operation) && value === undefined) return undefined;
	const { year } = getZonedDateParts(now, SHOP_TIME_ZONE);
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 2000 || value > year + 1)
		throw new HttpsError('invalid-argument', 'A valid program year is required.');
	if (operation === 'yearly-reset' && value !== year - 1)
		throw new HttpsError('failed-precondition', 'The yearly reset must target the previous calendar year.');
	if (operation === 'initialize-schedule' && value !== year)
		throw new HttpsError('failed-precondition', 'Schedule initialization must target the current calendar year.');
	return value;
}

function scheduleSlots(value: unknown, year: number): OwnerScheduleSlotInput[] {
	if (!Array.isArray(value) || !value.length || value.length > MAX_SCHEDULE_SLOTS) {
		throw new HttpsError(
			'invalid-argument', `Schedule initialization requires 1-${MAX_SCHEDULE_SLOTS} slots.`,
		);
	}
	return value.map((candidate: unknown) => {
		const { programYear, dateTime, maxSlots, enabled } = requireObject(
			candidate, ['programYear', 'dateTime', 'maxSlots', 'enabled'],
			'Invalid schedule slot.', 'Schedule slot contains unsupported fields.',
		);
		const date = new Date(String(dateTime));
		if (programYear !== year || date.getFullYear() !== year ||
			typeof maxSlots !== 'number' || !Number.isInteger(maxSlots) || maxSlots < 0 ||
			typeof enabled !== 'boolean') {
			throw new HttpsError('invalid-argument', 'Schedule slot values are invalid.');
		}
		return { programYear: year, dateTime: date.toISOString(), maxSlots, enabled };
	});
}

function parsePreviewRequest(data: unknown, now: Date): PreviewOwnerOperationRequest {
	const input = requireObject(data, ['operation', 'programYear', 'slots']);
	const operation = OWNER_OPERATION_TYPES.find((type) => type === input['operation']);
	if (!operation) throw new HttpsError('invalid-argument', 'Unknown owner operation.');
	const programYear = requireProgramYear(operation, input['programYear'], now);
	let slots: OwnerScheduleSlotInput[] | undefined;
	if (operation === 'initialize-schedule' && programYear !== undefined) {
		slots = scheduleSlots(input['slots'], programYear);
	} else if (input['slots'] !== undefined) {
		throw new HttpsError('invalid-argument', 'Schedule slots are not accepted for this operation.');
	}
	assertSeasonOpen(operation, now);
	return { operation, programYear, slots };
}

const countCollection = async (name: string): Promise<number> =>
	(await admin.firestore().collection(name).count().get()).data().count;

const countCustomerAuthUsers = async (): Promise<number> => {
	let count = 0;
	for await (const users of customerAuthUserBatches()) {
		count += users.length;
	}
	return count;
};

const buildCounts = async (
	operation: OwnerOperationType,
	programYear: number | undefined,
	slots: OwnerScheduleSlotInput[] | undefined,
): Promise<OwnerOperationCounts> => {
	switch (operation) {
		case 'queue-reminder-emails':
			return { eligibleRegistrations: (await loadReminderCandidates(programYear as number)).length };
		case 'export-marketing-emails':
			return { users: (await marketingAudience().count().get()).data().count };
		case 'export-registered-emails':
			return { registrations: (await registeredAudience(programYear as number)).length };
		case 'rebuild-checkin-stats':
		case 'repair-checkin-flags':
			return { checkins: await countCollection(COLLECTION_SCHEMA.checkins) };
		case 'initialize-schedule':
			return { requestedSlots: slots?.length ?? 0 };
		case 'yearly-reset': {
			const counts: OwnerOperationCounts = { authUsers: await countCustomerAuthUsers() };
			for (const [key, collection] of Object.entries(RESET_COLLECTIONS)) {
				counts[key] = await countCollection(collection);
			}
			return counts;
		}
	}
};

export const assertRecentMarketingExport = async (
	now = new Date(),
): Promise<void> => {
	let query = admin
		.firestore()
		.collection(COLLECTION_SCHEMA.ownerOperations)
		.where('operation', '==', 'export-marketing-emails')
		.select('status', 'exportPath', 'completedAt', 'updatedAt')
		.limit(EXPORT_CHECK_PAGE_SIZE);
	const cutoff = now.getTime() - EXPORT_RETENTION_MS;
	while (true) {
		const snapshot = await query.get();
		for (const doc of snapshot.docs) {
			const candidate = doc.data() as StoredOperation;
			if (candidate.status !== 'succeeded' || !candidate.exportPath) continue;
			const completed = toDate(candidate.completedAt ?? candidate.updatedAt).getTime();
			if (!Number.isFinite(completed) || completed < cutoff) continue;
			const [exists] = await admin.storage().bucket().file(candidate.exportPath).exists();
			if (exists) return;
		}
		if (snapshot.docs.length < EXPORT_CHECK_PAGE_SIZE) break;
		query = query.startAfter(snapshot.docs[snapshot.docs.length - 1]);
	}
	throw new HttpsError(
		'failed-precondition',
		'Create a marketing email export before starting the yearly reset.',
	);
};

const confirmationPhrase = (
	operation: OwnerOperationType,
	targetProjectId: string,
	programYear?: number,
): string =>
	[
		operation.toUpperCase().replaceAll('-', ' '),
		targetProjectId,
		programYear?.toString(),
	]
		.filter(Boolean)
		.join(' ');

const toDate = (value: Date | admin.firestore.Timestamp): Date =>
	value instanceof Date ? value : value.toDate();

async function loadOperation(request: CallableRequest<GetOwnerOperationRequest>): Promise<{
	id: string;
	data?: StoredOperation;
}> {
	requireOwner(request);
	const { operationId } = requireObject(request.data, ['operationId'], 'Request must contain only an operation ID.');
	if (typeof operationId !== 'string' || !operationId.trim()) {
		throw new HttpsError('invalid-argument', 'Operation ID is required.');
	}
	const snapshot = await operationRef(operationId.trim()).get();
	return { id: snapshot.id, data: snapshot.exists ? snapshot.data() as StoredOperation : undefined };
}

export async function previewOwnerOperation(
	request: CallableRequest<PreviewOwnerOperationRequest>,
	now = new Date(),
): Promise<PreviewOwnerOperationResponse> {
	const actor = requireOwner(request);
	const parsed = parsePreviewRequest(request.data, now);
	if (parsed.operation === 'yearly-reset') {
		await assertRecentMarketingExport(now);
	}
	const targetProjectId = projectId();
	const { operation, programYear, slots } = parsed;
	const summary = {
		operation, projectId: targetProjectId,
		...(programYear !== undefined ? { programYear } : {}),
		counts: await buildCounts(operation, programYear, slots),
		confirmationPhrase: confirmationPhrase(operation, targetProjectId, programYear),
		seasonRestricted: isSeasonRestricted(operation),
	};
	const expiresAt = new Date(now.getTime() + PREVIEW_TTL_MS);
	const previewRef = admin.firestore().collection(COLLECTION_SCHEMA.ownerOperationPreviews).doc();
	await previewRef.create({
		...summary, actorUid: actor.uid, expiresAt, ...(slots ? { slots } : {}),
	} satisfies StoredPreview);
	return { ...summary, previewId: previewRef.id, expiresAt: expiresAt.toISOString() };
}

function checkPreview(
	preview: StoredPreview, actorUid: string, suppliedPhrase: string, now: Date,
): void {
	if (preview.actorUid !== actorUid || preview.projectId !== projectId())
		throw new HttpsError('permission-denied', 'This preview belongs to a different owner or project.');
	if (preview.consumedAt)
		throw new HttpsError('already-exists', 'This operation preview was already used.');
	if (toDate(preview.expiresAt).getTime() <= now.getTime())
		throw new HttpsError('deadline-exceeded', 'This operation preview has expired.');
	if (preview.confirmationPhrase !== suppliedPhrase)
		throw new HttpsError('invalid-argument', 'Confirmation phrase does not match.');
	assertSeasonOpen(preview.operation, now);
}

export async function startOwnerOperation(
	request: CallableRequest<StartOwnerOperationRequest>,
	now = new Date(),
): Promise<StartOwnerOperationResponse> {
	const actor = requireOwner(request);
	requireRecentAuthentication(actor.token, now);
	const input = requireObject(request.data, ['previewId', 'confirmationPhrase'], 'Invalid start request.');
	const previewId = typeof input['previewId'] === 'string' && input['previewId'].trim();
	const suppliedPhrase = typeof input['confirmationPhrase'] === 'string' && input['confirmationPhrase'].trim();
	if (!previewId || !suppliedPhrase) {
		throw new HttpsError('invalid-argument', 'Preview ID and confirmation phrase are required.');
	}
	const db = admin.firestore();
	const previewRef = db.collection(COLLECTION_SCHEMA.ownerOperationPreviews).doc(previewId);
	const operationRef = db.collection(COLLECTION_SCHEMA.ownerOperations).doc();
	const operationType = await db.runTransaction(async (transaction) => {
		const previewSnapshot = await transaction.get(previewRef);
		if (!previewSnapshot.exists) {
			throw new HttpsError('not-found', 'Operation preview not found.');
		}
		const preview = previewSnapshot.data() as StoredPreview;
		checkPreview(preview, actor.uid, suppliedPhrase, now);
		const lockRef = db.collection(COLLECTION_SCHEMA.ownerOperationLocks).doc(preview.operation);
		if ((await transaction.get(lockRef)).exists)
			throw new HttpsError('aborted', 'Another operation of this type is already active.');

		const { operation, projectId, actorUid, counts, programYear, slots } = preview;
		transaction.create(operationRef, {
			operation, projectId, actorUid, counts,
			...(programYear !== undefined ? { programYear } : {}),
			...(slots ? { slots } : {}),
			status: 'queued', stage: 'queued', progress: {}, createdAt: now, updatedAt: now,
		} satisfies StoredOperation);
		transaction.create(lockRef, { operationId: operationRef.id, createdAt: now });
		transaction.update(previewRef, { consumedAt: now });
		return preview.operation;
	});
	try {
		await operationQueue().enqueue({ operationId: operationRef.id });
	} catch (error) {
		log.error(
			'Failed to enqueue owner operation',
			{ operationId: operationRef.id, operation: operationType },
			error,
		);
		await Promise.all([
			operationRef.set(
				{
					status: 'failed',
					stage: 'enqueue-failed',
					errorMessage: 'Unable to enqueue the operation.',
					updatedAt: new Date(),
					completedAt: new Date(),
				},
				{ merge: true },
			),
			releaseLock(operationType, operationRef.id),
		]);
		throw new HttpsError('internal', 'Unable to enqueue the operation.');
	}
	return { operationId: operationRef.id, status: 'queued' };
}

export async function getOwnerOperation(
	request: CallableRequest<GetOwnerOperationRequest>,
): Promise<OwnerOperation> {
	const { id, data } = await loadOperation(request);
	if (!data) throw new HttpsError('not-found', 'Owner operation not found.');

	// Only expose public progress fields. Export paths and schedule inputs remain private.
	const { operation, status, projectId, programYear, actorUid, stage, counts, progress,
		result, errorMessage, createdAt, updatedAt, completedAt, backupOperationName, backupLocation } = data;
	return {
		id, operation, status, projectId, actorUid, stage,
		counts: counts ?? {}, progress: progress ?? {},
		createdAt: createdAt && toDate(createdAt).toISOString(),
		updatedAt: updatedAt && toDate(updatedAt).toISOString(),
		...(programYear !== undefined ? { programYear } : {}),
		...(result ? { result } : {}),
		...(errorMessage ? { errorMessage } : {}),
		...(completedAt ? { completedAt: toDate(completedAt).toISOString() } : {}),
		...(backupOperationName ? { backupOperationName } : {}),
		...(backupLocation ? { backupLocation } : {}),
	};
}

export async function getOwnerExportUrl(
	request: CallableRequest<GetOwnerOperationRequest>,
	now = new Date(),
): Promise<GetOwnerExportUrlResponse> {
	const { data } = await loadOperation(request);
	if (data?.status !== 'succeeded' || !data.exportPath)
		throw new HttpsError('failed-precondition', 'This operation does not have a completed export.');
	const expiresAt = new Date(now.getTime() + EXPORT_URL_TTL_MS);
	const [url] = await admin.storage().bucket().file(data.exportPath).getSignedUrl({
		action: 'read', expires: expiresAt,
	});
	return { url, expiresAt: expiresAt.toISOString() };
}
