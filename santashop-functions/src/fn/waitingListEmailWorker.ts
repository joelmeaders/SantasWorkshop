import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import type { Request } from 'firebase-functions/v2/tasks';
import admin from '../firebase-admin';
import { customerLanguageOrEnglish, type Registration, type User } from '../models';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { getWaitingListSettings } from '../utility/waiting-list-settings';
import { sendWaitingListEmail, waitingListSendingAllowed, waitingListSendRate } from '../utility/waiting-list-email';
import { waitingListRecovery, waitingListSendOutcome } from './waitingListDelivery';
import {
	activeWaitingListQuery, campaignCollection, campaignDate, enqueueWaitingListCampaign,
	type StoredWaitingListCampaign, type WaitingListWorkerRequest,
} from './waitingListCampaigns';

interface BatchMember {
	uid: string;
	membershipId: string;
}
interface WorkerCampaign extends StoredWaitingListCampaign {
	batch?: BatchMember[];
	batchCursor?: StoredWaitingListCampaign['cursor'];
}

const permission = async (): Promise<boolean> =>
	(await getWaitingListSettings()).emailSendingEnabled && await waitingListSendingAllowed();

function requireLease(current: DocumentSnapshot, token: string): void {
	if (current.data()?.['leaseToken'] !== token) throw new Error('Campaign worker lease changed.');
}

/** Timeouts and unknown outcomes can include a provider acceptance. */
export function classifyWaitingListSendError(error: unknown): 'failed' | 'uncertain' {
	const status = (error as { $metadata?: { httpStatusCode?: unknown } })?.$metadata?.httpStatusCode;
	if (typeof status !== 'number' || !Number.isSafeInteger(status)) return 'uncertain';
	return waitingListSendOutcome(status);
}

async function claim(
	ref: DocumentReference, receiptRef: DocumentReference, { uid, membershipId }: BatchMember,
	token: string, generation: number,
): Promise<User | undefined> {
	const db = admin.firestore();
	const registrationRef = db.doc(`registrations/${uid}`);
	return db.runTransaction(async (tx) => {
		const [current, receipt, registrationDoc, userDoc] = await Promise.all([
			tx.get(ref), tx.get(receiptRef), tx.get(registrationRef), tx.get(db.doc(`users/${uid}`)),
		]);
		requireLease(current, token);
		if (receipt.exists) {
			const previous = receipt.data();
			if (previous?.['state'] === 'sending') {
				tx.update(receiptRef, {
					state: 'uncertain', completedAt: new Date(), reason: 'The previous provider request was not confirmed.',
				});
				return undefined;
			}
			const rejected = previous?.['rejectedGeneration'];
			const recovery = waitingListRecovery(
				previous?.['state'] === 'failed', previous?.['retryable'] === true,
				Number.isSafeInteger(rejected) ? rejected : undefined, generation,
			);
			if (recovery === 'skip') return undefined;
			if (recovery === 'pause') throw new Error('Rejected delivery requires a manual resume.');
		}
		const registration = registrationDoc.data() as Registration | undefined;
		const user = userDoc.data() as User | undefined;
		const booked = registration?.registrationSubmittedOn || registration?.dateTimeSlot || registration?.hasCheckedIn;
		const consent = registration?.waitingList;
		if (booked && consent?.active) tx.update(registrationRef, { 'waitingList.active': false });
		const eligible = !booked && consent?.active && consent.membershipId === membershipId
			&& registration?.programYear === PROGRAM_YEAR && user?.emailAddress;
		const outcome = eligible
			? { state: 'sending', reason: '', startedAt: new Date(), completedAt: null }
			: { state: 'skipped', reason: 'Member is no longer eligible.', completedAt: new Date() };
		const record = { ...outcome, membershipId, retryable: false };
		if (receipt.exists) tx.update(receiptRef, record);
		else tx.create(receiptRef, record);
		return eligible ? user : undefined;
	});
}

async function deliver(
	ref: DocumentReference, campaign: WorkerCampaign, member: BatchMember, token: string,
): Promise<void> {
	const receipt = ref.collection('deliveries').doc(member.uid);
	const user = await claim(ref, receipt, member, token, campaign.generation);
	if (!user) return;
	const language = customerLanguageOrEnglish(user.preferredLanguage);
	const template = campaign.emails.find((email) => email.language === language);
	if (!template) {
		await receipt.update({ state: 'failed', reason: 'Frozen email template is unavailable.', completedAt: new Date() });
		return;
	}
	const simulated = process.env['FUNCTIONS_EMULATOR'] === 'true';
	let providerMessageId: string;
	try {
		providerMessageId = simulated
			? `emulator-${randomUUID()}`
			: await sendWaitingListEmail(user.emailAddress, user.firstName ?? '', template);
	} catch (error) {
		const state = classifyWaitingListSendError(error);
		await receipt.update({
			state, retryable: state === 'failed', rejectedGeneration: campaign.generation, completedAt: new Date(),
			reason: state === 'failed'
				? 'SES rejected this request. Resolve the delivery problem before resuming.'
				: 'Provider acceptance is unknown. This recipient will not be retried.',
		});
		// Even MessageRejected can indicate a sender problem. Pause before consuming the audience.
		throw new Error('Waiting-list delivery stopped. Review before resuming.', { cause: error });
	}
	// On a lost write response retry just the identical receipt, never the provider request.
	const accepted = {
		state: 'accepted', ...(simulated ? { simulated: true } : {}),
		providerMessageId, language, templateKey: template.templateKey,
		revisionId: template.revisionId, completedAt: new Date(),
	};
	try {
		await receipt.update(accepted);
	} catch {
		await receipt.update(accepted);
	}
}

async function acquire(ref: DocumentReference, token: string, generation: number): Promise<WorkerCampaign | undefined> {
	return admin.firestore().runTransaction(async (tx) => {
		const campaign = (await tx.get(ref)).data() as WorkerCampaign | undefined;
		if (!campaign || campaign.generation !== generation || campaign.programYear !== PROGRAM_YEAR ||
			campaign.status === 'completed' || campaign.status === 'paused') return undefined;
		if (campaign.leaseUntil && campaignDate(campaign.leaseUntil).valueOf() > Date.now())
			throw new Error('Another task holds the campaign lease.');
		tx.update(ref, {
			status: 'running', leaseToken: token, leaseUntil: new Date(Date.now() + 10 * 60_000),
			updatedAt: new Date(), message: '',
		});
		return campaign;
	});
}

async function nextPage({ createdAt, cursor }: WorkerCampaign): Promise<{
	batch: BatchMember[];
	batchCursor: NonNullable<WorkerCampaign['cursor']>;
} | undefined> {
	let query = activeWaitingListQuery(campaignDate(createdAt)).limit(50);
	if (cursor) query = query.startAfter(new Date(cursor.joinedOn), cursor.uid);
	const { docs } = await query.get();
	const last = docs.at(-1);
	if (!last) return undefined;
	return {
		batch: docs.map((doc) => ({
			uid: doc.id, membershipId: String(doc.data()['waitingList']?.membershipId ?? ''),
		})),
		batchCursor: { uid: last.id, joinedOn: campaignDate(last.data()['waitingList'].joinedOn).toISOString() },
	};
}

export default async function waitingListEmailWorker(request: Request<WaitingListWorkerRequest>): Promise<void> {
	const { campaignId, generation } = request.data;
	if (typeof campaignId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(campaignId) || !Number.isSafeInteger(generation))
		throw new Error('Invalid campaign task.');
	const deadline = Date.now() + 420_000;
	const ref = campaignCollection().doc(campaignId);
	const token = randomUUID();
	const campaign = await acquire(ref, token, generation);
	if (!campaign) return;

	async function update(changes: Partial<WorkerCampaign>): Promise<void> {
		await admin.firestore().runTransaction(async (tx) => {
			requireLease(await tx.get(ref), token);
			if (changes.status === 'completed') {
				const lock = campaignCollection().doc('_lock');
				if ((await tx.get(lock)).data()?.['campaignId'] === campaignId) tx.delete(lock);
			}
			tx.update(ref, { ...changes, updatedAt: new Date() });
		});
	}
	const pause = (message: string): Promise<void> => update({ status: 'paused', leaseUntil: new Date(0), message });

	try {
		if (!(await permission()))
			return await pause('Email permission is disabled or unavailable. Resume after checking settings.');
		const rate = process.env['FUNCTIONS_EMULATOR'] === 'true'
			? 1000 : Math.min(campaign.sendRate, await waitingListSendRate());

		let { batch, batchCursor } = campaign;
		if (!batch?.length) {
			const page = await nextPage(campaign);
			if (!page) return await update({ status: 'completed', leaseUntil: new Date(0) });
			await update(page);
			({ batch, batchCursor } = page);
		}
		let index = 0;
		while (index < batch.length && Date.now() <= deadline) {
			if (!(await permission())) return await pause('Email permission changed. Resume this campaign to continue.');
			await deliver(ref, campaign, batch[index], token);
			index++;
			await delay(Math.ceil(1000 / rate));
		}
		// Advance the cursor only after processing the whole saved page. Resume a partial page in place.
		const progress = index === batch.length ? { cursor: batchCursor, batch: [] } : { batch: batch.slice(index) };
		await update({ ...progress, leaseUntil: new Date(0) });
		await enqueueWaitingListCampaign(campaignId, generation);
	} catch {
		await pause('The campaign stopped. Review its results, then resume.');
	}
}
