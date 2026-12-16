import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import * as fc from 'fast-check';
import {
	createComponentWithoutTemplate,
	type ComponentInputs,
} from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import {
	compareRegistrations, includedChildCount,
} from './registration-review-comparison.component';
import { RegistrationReviewPageComponent } from './registration-review-page.component';
import {
	REGISTRATION_REVIEW_READER,
	type RegistrationReviewReader,
	type ReviewCaseDetail,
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

describe('RegistrationReviewPageComponent', () => {
	let fixture: ComponentInputs<RegistrationReviewPageComponent>;
	let component: RegistrationReviewPageComponent;
	const list = vi.fn<RegistrationReviewReader['list']>();
	const detail = vi.fn<RegistrationReviewReader['detail']>();
	const appendNote =
		vi.fn<NonNullable<RegistrationReviewReader['appendNote']>>();
	const setStatus =
		vi.fn<NonNullable<RegistrationReviewReader['setStatus']>>();

	const performAction =
		vi.fn<NonNullable<RegistrationReviewReader['performAction']>>();

	beforeEach(() => {
		list.mockReset().mockReturnValue(
			of({ cases: [entry], nextCursor: 'cursor-2' }),
		);
		detail.mockReset().mockReturnValue(of(entry));
		appendNote.mockReset();
		setStatus.mockReset();
		TestBed.configureTestingModule({
			imports: [RegistrationReviewPageComponent],
			providers: [
				{
					provide: REGISTRATION_REVIEW_READER,
					useValue: {
						list,
						detail,
						appendNote,
						setStatus,
						performAction,
					},
				},
			],
		});
		fixture = createComponentWithoutTemplate(
			RegistrationReviewPageComponent,
		);
		component = fixture.instance;
		TestBed.tick();
	});

	function enable(): void {
		fixture.setInput('claims', { owner: true });
		fixture.setInput('enabled', true);
		TestBed.tick();
	}

	it('makes no disabled requests and starts fresh pagination when the scoped search changes', () => {
		component.next();
		expect(component.detail().state).toBe('idle');
		expect(detail).not.toHaveBeenCalled();
		expect(list).not.toHaveBeenCalled();
		enable();
		component.previous();
		component.changeScope('open');
		TestBed.tick();
		expect(list).toHaveBeenCalledOnce();
		expect(list).toHaveBeenLastCalledWith({ scope: 'open', limit: 25 });
		component.next();
		TestBed.tick();
		expect(component.pageNumber()).toBe(2);
		expect(list).toHaveBeenLastCalledWith({
			scope: 'open',
			limit: 25,
			after: 'cursor-2',
		});
		component.next();
		TestBed.tick();
		expect(component.pageNumber()).toBe(2);
		component.previous();
		TestBed.tick();
		expect(component.pageNumber()).toBe(1);
		component.next();
		TestBed.tick();
		component.updateSearchMode('email-prefix');
		component.updateSearch('xy');
		component.submitSearch(new Event('submit'));
		expect(component.searchError()).toBe(true);
		expect(component.pageNumber()).toBe(2);
		component.updateSearch('  DEMO@  ');
		component.submitSearch(new Event('submit'));
		TestBed.tick();
		expect(component.pageNumber()).toBe(1);
		expect(list).toHaveBeenLastCalledWith({
			scope: 'open',
			limit: 25,
			search: 'demo@',
			searchMode: 'email-prefix',
		});
		component.changeScope('resolved');
		TestBed.tick();
		expect(list).toHaveBeenLastCalledWith({
			scope: 'resolved',
			limit: 25,
			search: 'demo@',
			searchMode: 'email-prefix',
		});
		component.updateSearchMode('exact');
		component.updateSearch('   ');
		component.submitSearch(new Event('submit'));
		component.clearSearch();
		TestBed.tick();
		expect(list).toHaveBeenLastCalledWith({ scope: 'resolved', limit: 25 });
	});

	it('surfaces refinement feedback for bounded searches and retries the current case', () => {
		list.mockReturnValueOnce(
			throwError(() => ({ code: 'functions/resource-exhausted' })),
		);
		enable();
		expect(component.listing().state).toBe('refine');
		component.retryList();
		TestBed.tick();
		expect(component.listing().state).toBe('ready');
		detail.mockReturnValueOnce(
			throwError(() => new Error('Synthetic case failure')),
		);
		component.open(entry.id);
		TestBed.tick();
		expect(component.detail().state).toBe('error');
		component.retryDetail();
		TestBed.tick();
		expect(component.detail().state).toBe('ready');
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
	it('pairs each registration with its own details in chronological order, putting missing times last', () => {
		enable();
		const record = (id: string, submitted: string) => ({
			id,
			name: id,
			email: '',
			appointment: '',
			submitted,
			children: [],
		});
		const [a, b] = entry.registrations;
		const early = '2026-11-15T16:12:00.000Z';
		const late = '2026-11-16T19:47:00.000Z';
		for (const [first, second, order] of [
			[late, early, [b, a]],
			['', early, [b, a]],
			[late, late, [a, b]],
			[early, late, [a, b]],
		] as const) {
			detail.mockReturnValueOnce(
				of({
					...entry,
					records: [record(a, first), record(b, second)],
				}),
			);
			component.open(entry.id);
			component.retryDetail();
			TestBed.tick();
			const result = component.detail();
			if (result.state !== 'ready') throw Error('Expected the selected case');
			expect(
				compareRegistrations(result.value)
					.map(({ id, record }) => [id, record?.id]),
			).toEqual(order.map((id) => [id, id]));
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

	it('rejects invalid status changes and ignores late replies for a different case', () => {
		enable();
		component.open(entry.id);
		TestBed.tick();
		const result = component.detail();
		if (result.state !== 'ready') throw Error('Expected the selected case');
		expect(compareRegistrations(result.value).map((r) => r.id)).toEqual(
			entry.registrations,
		);
		for (const status of ['unknown', 'new']) {
			component.updateStatusDraft(status);
			component.saveStatus();
		}
		expect(setStatus).not.toHaveBeenCalled();
		const response = new Subject<ReviewCaseDetail>();
		setStatus.mockReturnValue(response);
		component.updateStatusDraft('hold');
		component.saveStatus();
		component.open('NEXT');
		response.next({ ...entry, status: 'hold' });
		expect(component.selectedId()).toBe('NEXT');
		expect(component.feedback()).toBe('');
	});
	it('keeps the next note draft when the previous receipt arrives', () => {
		enable();
		component.open(entry.id);
		TestBed.tick();
		const response = new Subject<NonNullable<ReviewCaseDetail['notes']>[number]>();
		appendNote.mockReturnValue(response);
		component.note.set('First note');
		component.appendNote();
		component.note.set('Next draft');
		response.next({ id: 'n1', author: 'Reviewer', at: entry.lastActionAt, text: 'First note' });
		TestBed.tick();
		expect(component.note()).toBe('Next draft');
		expect(component.noteSaving()).toBe(false);
		component.appendNote();
		expect(appendNote.mock.calls[1][0].text).toBe('Next draft');
		expect(appendNote.mock.calls[1][0].noteId).not.toBe(appendNote.mock.calls[0][0].noteId);
	});

	it('ignores an old resolution after the reviewer leaves and reopens a case', () => {
		enable();
		component.open(entry.id);
		TestBed.tick();
		const response = new Subject<ReviewCaseDetail>();
		setStatus.mockReturnValue(response);
		component.updateStatusDraft('resolved');
		component.saveStatus();
		component.open('NEXT');
		TestBed.tick();
		component.open(entry.id);
		TestBed.tick();
		component.note.set('A fresh draft');
		response.next({ ...entry, status: 'resolved' });
		expect(component.selectedId()).toBe(entry.id);
		expect(component.note()).toBe('A fresh draft');
		expect(component.statusSaving()).toBe(false);
		expect(component.feedback()).toBe('');
	});

	it('keeps a stable note ID on a lost receipt and clears detail after resolving from the open queue', () => {
		enable();
		component.open(entry.id);
		TestBed.tick();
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
			component.note.set(text);
			expect(component.noteValid()).toBe(false);
			component.appendNote();
		}
		expect(appendNote).not.toHaveBeenCalled();
		component.note.set('  Synthetic retry note  ');
		expect(component.noteValid()).toBe(true);
		component.appendNote();
		expect(component.noteError()).toBe(true);
		component.appendNote();
		expect(component.noteSaving()).toBe(true);
		component.appendNote();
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
		expect(component.note()).toBe('');
		TestBed.tick();
		setStatus
			.mockReturnValueOnce(throwError(() => new Error('offline')))
			.mockReturnValueOnce(of({ ...entry, status: 'resolved' }));
		component.updateStatusDraft('resolved');
		expect(setStatus).not.toHaveBeenCalled();
		component.note.set('Unsaved handoff');
		component.saveStatus();
		expect(setStatus).not.toHaveBeenCalled();
		component.note.set('');
		component.saveStatus();
		expect(component.statusError()).toBe(true);
		expect(component.selectedId()).toBe(entry.id);
		component.saveStatus();
		expect(component.statusError()).toBe(false);
		TestBed.tick();
		expect(setStatus).toHaveBeenCalledWith({
			id: entry.id,
			status: 'resolved',
		});
		expect(component.selectedId()).toBeUndefined();
		expect(component.feedback()).toBe(
			'Review resolved. Find this case under Resolved or All.',
		);
	});
});
