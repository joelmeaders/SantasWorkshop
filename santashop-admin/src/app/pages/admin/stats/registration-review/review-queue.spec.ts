import { settle } from '../../../../../test-helpers';
import { signal } from '@angular/core';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import {
	compareRegistrations, includedChildCount,
} from './review-comparison';
import { ReviewQueue } from './review-queue';
import {
	type ReviewClaims,
	REGISTRATION_REVIEW_READER,
	type RegistrationReviewReader,
	type ReviewCaseDetail, type ReviewCaseRegistration,
} from './registration-review-reader';

const entry: ReviewCaseDetail = {
	id: 'DEMO-CASE',
	season: 2026,
	registrations: ['DEMO-R1', 'DEMO-R2'],
	tier: 'strict',
	evidence: {
		firstNameMatches: 2,
		exactDateMatches: 1,
		fullNameMatches: 1,
		dobConflicts: 0,
		missingDobComparisons: 0,
		sameAdultName: false,
		reliableContact: false,
		sameZip: false,
		rosterSizes: [2, 3],
	},
	lastActionAt: '2026-11-17T15:00:00Z',
	history: [],
	status: 'new',
};

describe('ReviewQueue', () => {
	const enabled = signal(false);
	const claims = signal<ReviewClaims | undefined>(undefined);
	const returnToQueue = vi.fn();
	let queue: ReviewQueue;
	const list = vi.fn<RegistrationReviewReader['list']>();
	const detail = vi.fn<RegistrationReviewReader['detail']>();
	const appendNote =
		vi.fn<NonNullable<RegistrationReviewReader['appendNote']>>();
	const setStatus =
		vi.fn<NonNullable<RegistrationReviewReader['setStatus']>>();

	beforeEach(() => {
		list.mockReset().mockReturnValue(
			of({ cases: [entry], nextCursor: 'cursor-2' }),
		);
		detail.mockReset().mockReturnValue(of(entry));
		appendNote.mockReset();
		setStatus.mockReset();
		TestBed.configureTestingModule({
			providers: [{ provide: REGISTRATION_REVIEW_READER, useValue: { list, detail, appendNote, setStatus } }],
		});
		enabled.set(false);
		claims.set(undefined);
		returnToQueue.mockClear();
		queue = TestBed.runInInjectionContext(() => new ReviewQueue(enabled, claims, returnToQueue));
	});

	async function enable(): Promise<void> {
		claims.set({ owner: true });
		enabled.set(true);
		await settle();
	}

	it('makes no disabled requests and starts fresh pagination when the scoped search changes', async () => {
		queue.next();
		expect(queue.detail().state).toBe('idle');
		expect(detail).not.toHaveBeenCalled();
		expect(list).not.toHaveBeenCalled();
		await enable();
		queue.previous();
		queue.changeScope('open');
		await settle();
		expect(list).toHaveBeenCalledOnce();
		expect(list).toHaveBeenLastCalledWith({ scope: 'open', limit: 25 });
		queue.next();
		await settle();
		expect(queue.pageNumber()).toBe(2);
		expect(list).toHaveBeenLastCalledWith({
			scope: 'open',
			limit: 25,
			after: 'cursor-2',
		});
		queue.next();
		await settle();
		expect(queue.pageNumber()).toBe(2);
		queue.previous();
		await settle();
		expect(queue.pageNumber()).toBe(1);
		queue.next();
		await settle();
		queue.updateSearchMode('email-prefix');
		queue.updateSearch('xy');
		queue.submitSearch();
		expect(queue.searchError()).toBe(true);
		expect(queue.pageNumber()).toBe(2);
		queue.updateSearch('  DEMO@  ');
		queue.submitSearch();
		await settle();
		expect(queue.pageNumber()).toBe(1);
		expect(list).toHaveBeenLastCalledWith({
			scope: 'open',
			limit: 25,
			search: 'demo@',
			searchMode: 'email-prefix',
		});
		queue.changeScope('resolved');
		await settle();
		expect(list).toHaveBeenLastCalledWith({
			scope: 'resolved',
			limit: 25,
			search: 'demo@',
			searchMode: 'email-prefix',
		});
		queue.updateSearchMode('exact');
		queue.updateSearch('   ');
		queue.submitSearch();
		queue.clearSearch();
		await settle();
		expect(list).toHaveBeenLastCalledWith({ scope: 'resolved', limit: 25 });
	});

	it('drops the previous case immediately and ignores late details after access is revoked', async () => {
		await enable();
		queue.open(entry.id);
		await settle();
		expect(queue.detail().state).toBe('ready');
		const pending = new Subject<ReviewCaseDetail>();
		detail.mockReturnValueOnce(pending);
		queue.open('NEXT');
		expect(queue.detail().state).toBe('loading');
		TestBed.tick();
		claims.set({ roles: ['admin'] });
		expect(queue.listing().state).toBe('unavailable');
		expect(queue.detail().state).toBe('idle');
		pending.next({ ...entry, id: 'NEXT' });
		await settle();
		expect(queue.detail().state).toBe('idle');
		expect(queue.notesWritable()).toBe(false);
	});

	it('surfaces refinement feedback for bounded searches and retries the current case', async () => {
		list.mockReturnValueOnce(
			throwError(() => ({ code: 'functions/resource-exhausted' })),
		);
		await enable();
		expect(queue.listing().state).toBe('refine');
		queue.retryList();
		await settle();
		expect(queue.listing().state).toBe('ready');
		detail.mockReturnValueOnce(
			throwError(() => new Error('Synthetic case failure')),
		);
		queue.open(entry.id);
		await settle();
		expect(queue.detail().state).toBe('error');
		queue.retryDetail();
		await settle();
		expect(queue.detail().state).toBe('ready');
	});

	it('counts only included children, including legacy records without flags', () => {
		const flag = fc.option(fc.boolean(), { nil: undefined });
		fc.assert(
			fc.property(
				fc.array(fc.record({ removed: flag, enabled: flag })),
				(flags) => {
					const children = flags.map((item, index) => ({
						...item,
						name: 'Child ' + index,
						birthDate: '',
					}));
					const excluded = flags.filter(
						(f) => f.removed || f.enabled === false,
					);
					expect(includedChildCount(children)).toBe(
						flags.length - excluded.length,
					);
				},
			),
			{ seed: 20261213, numRuns: 20 },
		);
	});
	it('pairs each registration with its own details in chronological order, putting missing times last', async () => {
		await enable();
		const record = (id: string, submitted: string): ReviewCaseRegistration => ({
			id, submitted, name: id, email: '', appointment: '', children: [],
		});
		const [a, b] = entry.registrations;
		const early = '2026-11-15T16:12:00.000Z';
		const late = '2026-11-16T19:47:00.000Z';
		for (const [first, second, order, blockOperationPhase, restriction] of [
			[late, early, [b, a], 'applying', ['Sign-in restriction pending']],
			['', early, [b, a], 'failed', ['Sign-in restriction needs review']],
			[late, late, [a, b], 'cleared', ['Verify sign-in separately']],
			[early, late, [a, b], 'confirmed', []],
		] as const) {
			const records: ReviewCaseDetail['records'] = [
				{ ...record(a, first), checkedIn: true, accessDisabled: true },
				{ ...record(b, second), canceled: true, blacklisted: true, blockOperationPhase },
			];
			detail.mockReturnValueOnce(of({ ...entry, records }));
			queue.open(entry.id);
			queue.retryDetail();
			await settle();
			const result = queue.detail();
			if (result.state !== 'ready') throw Error('Expected the selected case');
			const comparison = compareRegistrations(result.value);
			expect(comparison.map(({ id, record }) => [id, record?.id])).toEqual(order.map(id => [id, id]));
			expect(comparison.find(row => row.id === a)?.states).toEqual(['Checked in', 'Shopper access disabled']);
			expect(comparison.find(row => row.id === b)?.states).toEqual(['Canceled', 'Email blocked', ...restriction]);
		}
		const language = TestBed.inject(AdminLanguageService);
		expect(language.eventTime(early, 'appointment')).toBe(
			'Nov 15, 2026, 9:12 AM MT',
		);
		expect(language.eventTime('Dec 8, 10:00 AM', 'appointment')).toBe(
			'Dec 8, 10:00 AM',
		);
		expect(language.eventTime('', 'appointment')).toBe('Not available');
		expect(language.eventTime('bad')).toBe('Not available');
	});

	it('rejects invalid status changes and ignores late replies for a different case', async () => {
		await enable();
		queue.open(entry.id);
		await settle();
		const result = queue.detail();
		if (result.state !== 'ready') throw Error('Expected the selected case');
		expect(compareRegistrations(result.value).map((r) => r.id)).toEqual(
			entry.registrations,
		);
		for (const status of ['unknown', 'new']) {
			queue.updateStatusDraft(status);
			queue.saveStatus();
		}
		expect(setStatus).not.toHaveBeenCalled();
		const response = new Subject<ReviewCaseDetail>();
		setStatus.mockReturnValue(response);
		queue.updateStatusDraft('hold');
		queue.saveStatus();
		queue.open('NEXT');
		response.next({ ...entry, status: 'hold' });
		expect(queue.selectedId()).toBe('NEXT');
		expect(queue.feedback()).toBe('');
	});
	it('keeps the next note draft when the previous receipt arrives', async () => {
		await enable();
		queue.open(entry.id);
		await settle();
		const response = new Subject<NonNullable<ReviewCaseDetail['notes']>[number]>();
		appendNote.mockReturnValue(response);
		queue.note.set('First note');
		queue.appendNote();
		queue.note.set('Next draft');
		response.next({ id: 'n1', author: 'Reviewer', at: entry.lastActionAt, text: 'First note' });
		await settle();
		expect(queue.note()).toBe('Next draft');
		expect(queue.noteSaving()).toBe(false);
		queue.appendNote();
		expect(appendNote.mock.calls[1][0].text).toBe('Next draft');
		expect(appendNote.mock.calls[1][0].noteId).not.toBe(appendNote.mock.calls[0][0].noteId);
	});

	it('ignores an old resolution after the reviewer leaves and reopens a case', async () => {
		await enable();
		queue.open(entry.id);
		await settle();
		const response = new Subject<ReviewCaseDetail>();
		setStatus.mockReturnValue(response);
		queue.updateStatusDraft('resolved');
		queue.saveStatus();
		queue.open('NEXT');
		await settle();
		queue.open(entry.id);
		await settle();
		queue.note.set('A fresh draft');
		response.next({ ...entry, status: 'resolved' });
		expect(queue.selectedId()).toBe(entry.id);
		expect(queue.note()).toBe('A fresh draft');
		expect(queue.statusSaving()).toBe(false);
		expect(queue.feedback()).toBe('');
	});

	it('keeps a stable note ID on a lost receipt and clears detail after resolving from the open queue', async () => {
		await enable();
		queue.open(entry.id);
		await settle();
		const response = new Subject<
			NonNullable<ReviewCaseDetail['notes']>[number]
		>();
		appendNote
			.mockReturnValueOnce(
				throwError(
					() => new Error('Synthetic note acknowledgement failure'),
				),
			)
			.mockReturnValueOnce(response);
		for (const text of ['   ', '...', 'test\u0000note', 'a'.repeat(1_001)]) {
			queue.note.set(text);
			expect(queue.noteValid()).toBe(false);
			queue.appendNote();
		}
		expect(appendNote).not.toHaveBeenCalled();
		queue.note.set('  Synthetic retry note  ');
		expect(queue.noteValid()).toBe(true);
		queue.appendNote();
		expect(queue.noteError()).toBe(true);
		queue.appendNote();
		expect(queue.noteSaving()).toBe(true);
		queue.appendNote();
		expect(appendNote).toHaveBeenCalledTimes(2);
		expect(appendNote.mock.calls[0][0]).toEqual(
			appendNote.mock.calls[1][0],
		);
		const [{ noteId }] = appendNote.mock.calls[1];
		response.next({
			id: noteId,
			text: 'Synthetic retry note',
			author: 'DEMO-OWNER',
			at: entry.lastActionAt,
		});
		expect(queue.note()).toBe('');
		await settle();
		setStatus
			.mockReturnValueOnce(throwError(() => new Error('offline')))
			.mockReturnValueOnce(of({ ...entry, status: 'resolved' }));
		queue.updateStatusDraft('resolved');
		expect(setStatus).not.toHaveBeenCalled();
		queue.note.set('Unsaved handoff');
		queue.saveStatus();
		expect(setStatus).not.toHaveBeenCalled();
		queue.note.set('');
		queue.saveStatus();
		expect(queue.statusError()).toBe(true);
		expect(queue.selectedId()).toBe(entry.id);
		queue.saveStatus();
		expect(queue.statusError()).toBe(false);
		await settle();
		expect(setStatus).toHaveBeenCalledWith({
			id: entry.id,
			status: 'resolved',
		});
		expect(queue.selectedId()).toBeUndefined();
		expect(returnToQueue).toHaveBeenCalledOnce();
		expect(queue.feedback()).toBe(
			'Review resolved. Find this case under Resolved or All.',
		);
	});
});
