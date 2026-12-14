import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import { reviewStore } from '../helpers/review-store.unit-helper';
import {
	addRegistrationReviewNote,
	getRegistrationReviewCase,
	listRegistrationReviewCases,
	setRegistrationReviewStatus,
} from '../../../src/fn/registrationReview';
import perform from '../../../src/fn/performRegistrationReviewAction';
import deliver from '../../../src/fn/sendRegistrationReviewEmail';
import type { QueryDocumentSnapshot } from 'firebase-admin/firestore';

const id = 'a'.repeat(64);
const path = 'registrationReviewSeasons/2025/cases/' + id;
const shopper = 'registrations/left';
const reviewer = <T>(data: T) =>
	createCallableRequest(data, {
		uid: 'reviewer',
		roles: ['admin', 'registration-review'],
	});
const email = 'shopper@example.com';
const now = new Date('2025-12-01T10:00:00Z');
const slot = { id: 'morning', dateTime: now };
const child = { id: 1, firstName: 'Lee', lastName: 'Snow', enabled: true };
const registration = {
	programYear: 2025,
	emailAddress: email,
	registrationSubmittedOn: now,
	dateTimeSlot: slot,
	qrcode: 'old',
	qrCodeStoragePath: 'old.png',
	children: [child],
};
const input = {
	caseId: id,
	registrationId: 'left',
	mutationId: 'review-123',
	expectedRevision: '42:1',
	action: 'contact',
	reason: 'verify-registration',
};
const contact = { ...input, notification: { recipient: email } };
let store: ReturnType<typeof reviewStore>;
beforeEach(() => {
	store = reviewStore();
	store.records.set(path, {
		id,
		season: 2025,
		registrations: ['left', 'right'],
		status: 'new',
		history: [],
		searchReferences: [id, 'left', 'right'],
	});
	store.records.set(shopper, registration);
	store.records.set('users/left', {});
});

describe('review queue', () => {
	it('requires separate review access even for administrators', async () => {
		await expect(
			getRegistrationReviewCase(
				createCallableRequest({ id }, { roles: ['admin'] }),
			),
		).rejects.toMatchObject({ code: 'permission-denied' });
	});
	it('shows actionable current children and keeps older seasons private', async () => {
		store.records.set('registrations/right', {
			...registration,
			programYear: 2024,
		});
		store.records.set(shopper, {
			...registration,
			children: [null, child, { ...child, programYearAdded: 2026 }],
		});
		store.records.set(shopper + '/review/roster', { children: [child] });
		store.page();
		const {
			registrationDetails: [left, right],
		} = await getRegistrationReviewCase(reviewer({ id }));
		expect(right).toBeNull();
		expect(left).toMatchObject({
			expectedRevision: '42:1',
			children: [
				{ name: 'Lee Snow', childIndex: 1, enabled: true },
				{ removed: true, enabled: false },
			],
			availableActions: expect.arrayContaining([
				'cancel',
				'restoreChild',
				'editChild',
			]),
		});
		store.records.set('checkins/left', {});
		store.page();
		expect(
			(await getRegistrationReviewCase(reviewer({ id })))
				.registrationDetails[0]?.availableActions,
		).toEqual([]);
	});
	it('closes a case once and preserves the original status history on retry', async () => {
		const request = reviewer({ id, status: 'resolved' as const });
		store.page();
		store.page();
		await setRegistrationReviewStatus(request);
		const result = await setRegistrationReviewStatus(request);
		expect(result.history).toMatchObject([
			{ actorUid: 'reviewer', from: 'new', to: 'resolved' },
		]);
		expect(store.records.get(path)).toMatchObject({ hasOpenStatus: false });
	});
	it('accepts an identical note retry but rejects replacement text', async () => {
		const note = { id, noteId: 'note1', text: 'Verified both rosters' };
		const notePath = path + '/notes/note1';
		store.page();
		await addRegistrationReviewNote(reviewer(note));
		store.page(notePath);
		expect(
			(await addRegistrationReviewNote(reviewer(note))).notes,
		).toMatchObject([{ text: note.text, actorUid: 'reviewer' }]);
		await expect(
			addRegistrationReviewNote(reviewer({ ...note, text: 'Changed' })),
		).rejects.toMatchObject({ code: 'already-exists' });
	});
	it.each([
		{ search: 'bad@' },
		{ search: 'x/y' },
		{ search: 'ab', searchMode: 'email-prefix' as const },
		{ limit: 101 },
		{ after: 'bad' },
	])('rejects invalid queue options %j', async (data) => {
		await expect(
			listRegistrationReviewCases(reviewer(data)),
		).rejects.toMatchObject({ code: 'invalid-argument' });
	});
	it('returns only the requested page and a cursor without private history', async () => {
		store.page(shopper);
		store.page(path, path + 'b');
		const page = await listRegistrationReviewCases(
			reviewer({ search: email, limit: 1 }),
		);
		expect(page.nextCursor).toBe(id);
		expect(page.cases).toMatchObject([{ id }]);
		expect(page.cases[0]).not.toHaveProperty('history');
		await expect(
			listRegistrationReviewCases(
				reviewer({ search: 'another', after: id }),
			),
		).rejects.toMatchObject({ code: 'invalid-argument' });
	});
	it('never returns the whole queue on an empty or excessively broad email lookup', async () => {
		const request = reviewer({
			search: 'sho',
			searchMode: 'email-prefix' as const,
		});
		store.page();
		await expect(listRegistrationReviewCases(request)).resolves.toEqual({
			cases: [],
			nextCursor: null,
		});
		store.page(
			...Array.from({ length: 21 }, (_, i) => 'registrations/user' + i),
		);
		await expect(
			listRegistrationReviewCases(request),
		).rejects.toMatchObject({ code: 'resource-exhausted' });
	});
});

describe('review actions', () => {
	it.each([
		{ expectedRevision: '41:0', code: 'aborted' },
		{ notification: { recipient: 'other@example.com' }, code: 'aborted' },
		{ notification: undefined, code: 'invalid-argument' },
		{ registrationId: 'unknown', code: 'not-found' },
	])('rejects stale or invalid contact %j', async ({ code, ...changes }) => {
		await expect(
			perform(reviewer({ ...contact, ...changes })),
		).rejects.toMatchObject({ code });
		expect(store.records.size).toBe(3);
	});
	it('keeps the final submitted child and allows a removed sibling to be restored', async () => {
		const remove = {
			...input,
			action: 'removeChild',
			reason: 'duplicate-child-entry',
			childIndex: 0,
		};
		await expect(perform(reviewer(remove))).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		const sibling = { ...child, id: 2 };
		store.records.set(shopper, {
			...registration,
			children: [child, sibling],
		});
		await perform(reviewer(remove));
		expect(store.records.get(shopper)).toMatchObject({
			children: [sibling],
			includedInRegistrationStats: false,
		});
		await perform(
			reviewer({
				...remove,
				mutationId: 'restore-1',
				action: 'restoreChild',
				reason: 'child-removed-in-error',
			}),
		);
		expect(store.records.get(shopper)?.['children']).toEqual([
			sibling,
			child,
		]);
	});
	it('requires a new action ID to change a recorded access decision', async () => {
		const disable = {
			...input,
			action: 'disable',
			reason: 'duplicate-registration',
		};
		await perform(reviewer(disable));
		expect(
			store.records.get('shopperAccess/left/audit/current'),
		).toMatchObject({ disabled: true, updatedBy: 'reviewer' });
		const enable = {
			...input,
			action: 'enable',
			reason: 'reviewed-and-cleared',
		};
		await expect(perform(reviewer(enable))).rejects.toMatchObject({
			code: 'already-exists',
		});
		await perform(reviewer({ ...enable, mutationId: 'enable-123' }));
		expect(store.records.get('shopperAccess/left')).toEqual({
			disabled: false,
		});
	});
	it('restores the canceled appointment with the same replacement ticket after an interrupted upload', async () => {
		store.records.set('registrationsearchindex/left', { code: 'old' });
		store.records.set('dateTimeSlots/morning', {
			...slot,
			programYear: 2025,
		});
		await perform(
			reviewer({
				...input,
				action: 'cancel',
				reason: 'duplicate-registration',
			}),
		);
		expect(store.records.has('registrationsearchindex/left')).toBe(false);
		expect(store.records.get(shopper)).not.toHaveProperty(
			'registrationSubmittedOn',
		);
		const restore = reviewer({
			...input,
			mutationId: 'restore-123',
			action: 'reinstate',
			reason: 'cancellation-in-error',
		});
		const upload = vi
			.fn()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue(undefined);
		await expect(perform(restore, undefined, now, upload)).rejects.toThrow(
			'offline',
		);
		expect(store.records.get(shopper)).toHaveProperty('cancelledOn');
		await perform(restore, undefined, now, upload);
		expect(upload.mock.calls[1]).toEqual(upload.mock.calls[0]);
		const code = upload.mock.calls[0]?.[2];
		expect(code).not.toBe('old');
		expect(store.records.get(shopper)).toMatchObject({
			dateTimeSlot: slot,
			qrcode: code,
			registrationSubmittedOn: now,
		});
		expect(store.records.get('registrationsearchindex/left')).toMatchObject(
			{ code },
		);
	});
});

describe('review notices', () => {
	const job = path + '/actions/' + input.mutationId + '/email/delivery';
	const send = vi.fn();
	const dispatch = async (): Promise<void> =>
		deliver(
			{ ref: store.db.doc(job) } as QueryDocumentSnapshot,
			now.toISOString(),
			{
				enabled: async () => true,
				isSink: () => false,
				send,
				sink: vi.fn(),
			},
			now,
		);
	beforeEach(async () => {
		await perform(reviewer(contact));
	});
	it('queues once and never retries an ambiguous provider result', async () => {
		expect(store.records.get(path)).toMatchObject({
			status: 'pending-shopper-response',
		});
		await expect(perform(reviewer(contact))).resolves.toMatchObject({
			notification: 'queued',
		});
		send.mockRejectedValueOnce(new Error('lost response'));
		await dispatch();
		await dispatch();
		expect(send).toHaveBeenCalledTimes(1);
		expect(store.records.get(job)).toMatchObject({ state: 'uncertain' });
	});
	it('does not send a queued notice after the address changes', async () => {
		store.records.set(shopper, {
			...registration,
			emailAddress: 'new@example.com',
		});
		await dispatch();
		expect(send).not.toHaveBeenCalled();
		expect(store.records.get(job)).toMatchObject({ state: 'superseded' });
	});
	it('does not recreate a job cleared during delivery', async () => {
		send.mockImplementationOnce(() => {
			store.records.delete(job);
			return Promise.resolve('sent');
		});
		await dispatch();
		expect(send).toHaveBeenCalledOnce();
		expect(store.records.has(job)).toBe(false);
	});
});

describe('review blocks', () => {
	const auth = {
		getUser: vi.fn(),
		updateUser: vi.fn(),
		revokeRefreshTokens: vi.fn(),
	};
	const block = {
		...contact,
		action: 'blacklist',
		reason: 'duplicate-registration',
	};
	const apply = (data: typeof block) =>
		perform(reviewer(data), undefined, now, undefined, auth);
	const details = async () => {
		store.page();
		return (await getRegistrationReviewCase(reviewer({ id })))
			.registrationDetails[0];
	};
	beforeEach(async () => {
		auth.getUser.mockResolvedValue({
			uid: 'left',
			email,
			emailVerified: true,
			disabled: false,
		});
		await perform(
			reviewer({
				...input,
				action: 'cancel',
				mutationId: 'cancel-123',
				reason: 'duplicate-registration',
			}),
		);
	});
	it('retries an interrupted revocation without clearing the block or notifying early', async () => {
		auth.revokeRefreshTokens.mockRejectedValueOnce(new Error('offline'));
		await expect(apply(block)).rejects.toMatchObject({
			code: 'unavailable',
			details: { reviewActionState: 'block-active-auth-unverified' },
		});
		expect(await details()).toMatchObject({
			blacklisted: true,
			blockOperationPhase: 'failed',
			availableActions: expect.arrayContaining(['blacklist']),
		});
		expect(
			store.records.has(
				path + '/actions/' + input.mutationId + '/email/delivery',
			),
		).toBe(false);
		await expect(apply(block)).resolves.toMatchObject({
			authAccess: 'disabled-and-revoked',
		});
		await apply(block);
		expect(auth.revokeRefreshTokens).toHaveBeenCalledTimes(2);
		expect(await details()).toMatchObject({
			blockOperationPhase: 'confirmed',
			availableActions: expect.arrayContaining(['unblacklist']),
		});
	});
	it('clears a confirmed block without enabling Auth and rejects stale block replays', async () => {
		await apply(block);
		const clear = {
			...block,
			action: 'unblacklist',
			reason: 'block-in-error',
			mutationId: 'unblock-123',
		};
		await expect(apply(clear)).resolves.toMatchObject({
			authAccess: 'requires-manual-review',
		});
		expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith('left', {
			disabled: true,
		});
		await expect(apply(block)).rejects.toMatchObject({ code: 'aborted' });
		expect(await details()).toMatchObject({
			blacklisted: false,
			blockOperationPhase: 'cleared',
			availableActions: expect.arrayContaining(['reinstate']),
		});
	});
	it('refuses to block an account after a verified address changes', async () => {
		auth.getUser.mockResolvedValueOnce({
			uid: 'left',
			email: 'different@example.com',
			emailVerified: true,
		});
		await expect(apply(block)).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		expect(auth.updateUser).not.toHaveBeenCalled();
		expect(await details()).toMatchObject({ blacklisted: false });
	});
});
