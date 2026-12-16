import type { CollectionReference, DocumentSnapshot, Query, Timestamp } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA, type PublicParameters, type WaitingListCampaign,
	type WaitingListCampaignPreview, type WaitingListEmailPreview,
} from '../models';
import { getBookingNow } from '../utility/booking-clock';
import { requireOwner } from '../utility/capabilities';
import { FUNCTION_REGION } from '../utility/function-region';
import { getPublicParameters, getPublicParametersForMutation } from '../utility/public-parameters';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { loadWaitingListEmails, waitingListSendingAllowed, waitingListSendRate } from '../utility/waiting-list-email';
import { getWaitingListSettings } from '../utility/waiting-list-settings';
import { requireObject, requireMutationId } from '../utility/callable-validation';
import { requireOpenPreRegistration } from './registrationMutationSupport';
import { hasWaitingListCapacity } from './waitingList';

export interface StoredWaitingListCampaign {
	simulated?: boolean;
	programYear: number;
	actorUid: string;
	status: WaitingListCampaign['status'];
	createdAt: Timestamp | Date;
	updatedAt: Timestamp | Date;
	memberCount: number;
	emails: WaitingListEmailPreview[];
	sendRate: number;
	generation: number;
	cursor?: { joinedOn: string; uid: string };
	leaseUntil?: Timestamp | Date;
	leaseToken?: string;
	message?: string;
}

export interface WaitingListWorkerRequest {
	campaignId: string;
	generation: number;
}

export const campaignCollection = (): CollectionReference =>
	admin.firestore().collection(COLLECTION_SCHEMA.waitingListCampaigns);
export const activeWaitingListQuery = (cutoff: Date): Query =>
	admin.firestore().collection(COLLECTION_SCHEMA.registrations)
		.where('programYear', '==', PROGRAM_YEAR)
		.where('waitingList.active', '==', true)
		.where('waitingList.joinedOn', '<=', cutoff)
		.orderBy('waitingList.joinedOn')
		.orderBy('__name__');
export const campaignDate = (value: Timestamp | Date): Date => value instanceof Date ? value : value.toDate();

export async function enqueueWaitingListCampaign(campaignId: string, generation: number): Promise<void> {
	await getFunctions(admin.app())
		.taskQueue<WaitingListWorkerRequest>(`locations/${FUNCTION_REGION}/functions/waitingListEmailWorker`)
		.enqueue({ campaignId, generation });
}

const count = async (query: Query): Promise<number> => (await query.count().get()).data().count;

function campaignId(request: CallableRequest<unknown>): string {
	requireOwner(request);
	return requireMutationId(requireObject(request.data, ['campaignId'])['campaignId']);
}

function recordOf(snapshot: DocumentSnapshot): StoredWaitingListCampaign {
	if (!snapshot.exists) throw new HttpsError('not-found', 'Campaign was not found.');
	return snapshot.data() as StoredWaitingListCampaign;
}

async function statusOf(id: string, snapshot?: DocumentSnapshot): Promise<WaitingListCampaign> {
	const ref = campaignCollection().doc(id);
	const record = recordOf(snapshot ?? await ref.get());
	const deliveries = ref.collection('deliveries');
	const [accepted, skipped, failed, uncertain] = await Promise.all(
		['accepted', 'skipped', 'failed', 'uncertain'].map((state) => count(deliveries.where('state', '==', state))),
	);
	return {
		id, accepted, skipped, failed, uncertain,
		simulated: record.simulated === true,
		programYear: record.programYear,
		status: record.status,
		createdAt: campaignDate(record.createdAt).toISOString(),
		updatedAt: campaignDate(record.updatedAt).toISOString(),
		memberCount: record.memberCount,
		...(record.message ? { message: record.message } : {}),
	};
}

async function dispatch(id: string, generation: number): Promise<WaitingListCampaign> {
	try {
		await enqueueWaitingListCampaign(id, generation);
	} catch {
		// A lost enqueue response must never pause a task that started or a later resume.
		const ref = campaignCollection().doc(id);
		await admin.firestore().runTransaction(async (tx) => {
			const record = (await tx.get(ref)).data() as StoredWaitingListCampaign | undefined;
			if (record?.generation !== generation || record.status !== 'queued') return;
			tx.update(ref, {
				status: 'paused', message: 'The job could not start. Resume this campaign.', updatedAt: new Date(),
			});
		});
	}
	return statusOf(id);
}

async function preview(readParameters: () => Promise<PublicParameters>): Promise<WaitingListCampaignPreview> {
	const blockedReasons: string[] = [];
	if (!(await getWaitingListSettings()).emailSendingEnabled)
		blockedReasons.push('Waiting-list email sending is disabled.');
	if (!(await waitingListSendingAllowed())) blockedReasons.push('Email delivery is disabled or unavailable.');
	try {
		requireOpenPreRegistration(await readParameters());
	} catch {
		blockedReasons.push('Registration is currently closed.');
	}
	if (!(await hasWaitingListCapacity(await getBookingNow(admin.firestore()))))
		blockedReasons.push('No future appointments have capacity.');
	let emails: WaitingListEmailPreview[] = [];
	try {
		emails = await loadWaitingListEmails();
		if (Buffer.byteLength(JSON.stringify(emails), 'utf8') > 700_000) {
			emails = [];
			blockedReasons.push('Waiting-list templates are too large. Use smaller templates.');
		}
	} catch {
		blockedReasons.push('Publish English and Spanish waiting-list templates.');
	}
	const memberCount = await count(activeWaitingListQuery(new Date()));
	if (!memberCount) blockedReasons.push('The waiting list is empty.');
	return { memberCount, canSend: blockedReasons.length === 0, blockedReasons, emails };
}

export async function previewWaitingListCampaign(request: CallableRequest<unknown>): Promise<WaitingListCampaignPreview> {
	requireOwner(request);
	requireObject(request.data, []);
	return preview(getPublicParameters);
}

function requireReviewedEmails(emails: WaitingListEmailPreview[], value: unknown): void {
	const revisions = requireObject(value, ['en', 'es']);
	for (const { language, revisionId, templateKey } of emails) {
		const expected = requireObject(revisions[language], ['templateKey', 'revisionId']);
		if (expected['revisionId'] !== revisionId || expected['templateKey'] !== templateKey)
			throw new HttpsError('aborted', 'Templates changed. Preview the campaign again.');
	}
}

export async function startWaitingListCampaign(request: CallableRequest<unknown>): Promise<WaitingListCampaign> {
	const actor = requireOwner(request);
	const data = requireObject(request.data, ['mutationId', 'revisions']);
	const id = requireMutationId(data['mutationId']);
	const ref = campaignCollection().doc(id);
	const existing = await ref.get();
	if (existing.exists) return statusOf(id, existing);

	const candidate = await preview(getPublicParametersForMutation);
	if (!candidate.canSend) throw new HttpsError('failed-precondition', candidate.blockedReasons.join(' '));
	requireReviewedEmails(candidate.emails, data['revisions']);
	const simulated = process.env['FUNCTIONS_EMULATOR'] === 'true';
	const sendRate = simulated ? 1 : await waitingListSendRate();
	const now = new Date();
	const memberCount = await count(activeWaitingListQuery(now));
	const lock = campaignCollection().doc('_lock');
	const created = await admin.firestore().runTransaction(async (tx) => {
		const [snapshot, currentLock] = await Promise.all([tx.get(ref), tx.get(lock)]);
		if (snapshot.exists) return false;
		if (currentLock.data()?.['campaignId'])
			throw new HttpsError('failed-precondition', 'Finish or resume the current waiting-list campaign first.');
		tx.create(ref, {
			programYear: PROGRAM_YEAR, actorUid: actor.uid, simulated, status: 'queued',
			createdAt: now, updatedAt: now, memberCount, emails: candidate.emails, sendRate, generation: 1,
		} satisfies StoredWaitingListCampaign);
		tx.set(lock, { campaignId: id });
		return true;
	});
	return created ? dispatch(id, 1) : statusOf(id);
}

export async function getWaitingListCampaign(request: CallableRequest<unknown>): Promise<WaitingListCampaign> {
	return statusOf(campaignId(request));
}

export async function listWaitingListCampaigns(request: CallableRequest<unknown>): Promise<WaitingListCampaign[]> {
	requireOwner(request);
	requireObject(request.data, []);
	const snapshot = await campaignCollection().where('programYear', '==', PROGRAM_YEAR)
		.orderBy('createdAt', 'desc').limit(10).get();
	return Promise.all(snapshot.docs.map((doc) => statusOf(requireMutationId(doc.id), doc)));
}

export async function resumeWaitingListCampaign(request: CallableRequest<unknown>): Promise<WaitingListCampaign> {
	const id = campaignId(request);
	if (!(await getWaitingListSettings()).emailSendingEnabled || !(await waitingListSendingAllowed()))
		throw new HttpsError('failed-precondition', 'Enable waiting-list email delivery before resuming.');
	const ref = campaignCollection().doc(id);
	const generation = await admin.firestore().runTransaction(async (tx) => {
		const record = recordOf(await tx.get(ref));
		if (record.programYear !== PROGRAM_YEAR || record.status === 'completed')
			throw new HttpsError('failed-precondition', 'This campaign cannot be resumed.');
		if (record.leaseUntil && campaignDate(record.leaseUntil).valueOf() > Date.now())
			throw new HttpsError('failed-precondition', 'The campaign is still running.');
		const next = record.generation + 1;
		tx.update(ref, { status: 'queued', generation: next, leaseToken: '', updatedAt: new Date(), message: '' });
		return next;
	});
	return dispatch(id, generation);
}
