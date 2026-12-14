import {
	ChangeDetectionStrategy, DestroyRef, Component, ElementRef, computed, inject,
	input, signal, viewChild, type Signal, type WritableSignal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, defer, finalize, map, of, startWith, switchMap, take, type Observable } from 'rxjs';
import { RegistrationReviewComparisonComponent, formatTime } from './registration-review-comparison.component';
import { reviewActionLabels } from './registration-review-tools.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import {
	REGISTRATION_REVIEW_READER, canReadRegistrationReview, normalizeReviewNote,
	normalizeReviewSearch, reviewNoteMaxLength, reviewStatuses, type ReviewNoteRequest, reviewSearchMaxLength,
	type ReviewCaseDetail, type ReviewClaims,
	type ReviewQueuePage, type ReviewQueueScope, type ReviewQueueStatus, type ReviewSearchMode,
} from './registration-review-reader';

type ReadState<T> =
	| { readonly state: 'unavailable' | 'idle' | 'loading' | 'error' | 'refine' }
	| { readonly state: 'ready'; readonly value: T };

function watchReview<T>(
	request: () => (() => Observable<T>) | null,
	empty: 'unavailable' | 'idle',
): Signal<ReadState<T>> {
	const initialValue: ReadState<T> = { state: empty };
	return toSignal(toObservable(computed(request)).pipe(
		switchMap((start) => start ? defer(start).pipe(
			map((value): ReadState<T> => ({ state: 'ready', value })),
			startWith({ state: 'loading' } as const),
			catchError((failure: unknown) => {
				const refine = failure && typeof failure === 'object' && 'code' in failure &&
					failure.code === 'functions/resource-exhausted';
				return of({ state: refine ? 'refine' : 'error' } as const);
			}),
		) : of(initialValue)),
	), { initialValue });
}

const labels: Record<ReviewQueueStatus, string> = {
	new: 'New',
	'pending-shopper-response': 'Waiting for shopper',
	hold: 'On hold',
	resolved: 'Resolved',
};

@Component({
	selector: 'admin-registration-review-page',
	templateUrl: './registration-review-page.component.html',
	styleUrl: './registration-review-page.component.scss',
	imports: [AdminTextPipe, RegistrationReviewComparisonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegistrationReviewPageComponent {
	private readonly reader = inject(REGISTRATION_REVIEW_READER, { optional: true });
	public readonly enabled = input(false);
	public readonly claims = input<ReviewClaims>();
	public readonly available = computed(() =>
		this.reader !== null && this.enabled() && canReadRegistrationReview(this.claims()),
	);

	protected readonly steps = [
		{ title: 'Pick a case', text: 'Start with a new case or search for a shopper.' },
		{ title: 'Compare registrations', text: 'Check the children’s names and birth dates on both registrations.' },
		{ title: 'Record the outcome', text: 'Leave a staff note and update the review status. If you’re unsure, put the case on hold.' },
	];
	protected readonly formatTime = formatTime;
	public readonly labels = labels;
	public readonly actionLabels = reviewActionLabels;
	public readonly statusOptions = reviewStatuses;
	public readonly statusHelp: Record<ReviewQueueStatus, string> = {
		new: 'Put this case back in the queue for an initial review.',
		'pending-shopper-response':
			'Use after reaching out when you still need a reply.',
		hold: 'Leave this case open while you get more information.',
		resolved:
			'Use when no further review is needed. Find the case under Resolved afterward.',
	};
	public readonly statusDraft = signal<ReviewQueueStatus | null>(null);
	public readonly scopes = [
		{ id: 'open', label: 'Open' },
		{ id: 'resolved', label: 'Resolved' },
		{ id: 'all', label: 'All' },
	] as const;
	public readonly scope = signal<ReviewQueueScope>('open');
	private readonly queueTitle = viewChild<ElementRef<HTMLElement>>('queueTitle');
	public readonly finishNoteFirst = computed(() => {
		const status = this.statusDraft();
		return !!status && this.leavesScope(status) && !!this.note().trim();
	});
	public readonly searchDraft = signal('');
	public readonly searchError = signal(false);
	public readonly search = signal('');
	public readonly searchModeDraft = signal<ReviewSearchMode>('exact');
	public readonly searchMode = signal<ReviewSearchMode>('exact');
	public readonly searchMaxLength = reviewSearchMaxLength;
	private readonly cursorTrail = signal<readonly string[]>([]);
	public readonly pageNumber = computed(() => this.cursorTrail().length + 1);
	private readonly listAttempt = signal(0);
	private readonly detailAttempt = signal(0);
	public readonly selectedId = signal<string | undefined>(undefined);
	private readonly destroyRef = inject(DestroyRef);
	public readonly notesWritable = computed(() => this.available() && !!this.reader?.appendNote);
	public readonly noteMaxLength = reviewNoteMaxLength;
	public readonly note = signal('');
	private noteIntent: ReviewNoteRequest | null = null;
	public readonly statusWritable = computed(() => this.available() && !!this.reader?.setStatus);
	public readonly statusSaving = signal(false);
	public readonly statusError = signal(false);
	public readonly feedback = signal('');
	public readonly noteSaving = signal(false);
	public readonly noteError = signal(false);
	private readonly noteText = computed(() => normalizeReviewNote(this.note()));
	public readonly noteValid = computed(() => this.noteText() !== null);
	protected readonly noteInvalid = computed(() => !!this.note().trim() && !this.noteValid());

	public readonly listing = watchReview<ReviewQueuePage>(() => {
		this.listAttempt();
		const reader = this.reader;
		if (!this.available() || !reader) return null;
		const search = this.search();
		const searchMode = this.searchMode();
		const scope = this.scope();
		const after = this.cursorTrail().at(-1);
		return (): Observable<ReviewQueuePage> => reader.list({
			scope, limit: 25,
			...(search ? { search } : {}),
			...(search && searchMode === 'email-prefix' ? { searchMode } : {}),
			...(after ? { after } : {}),
		});
	}, 'unavailable');

	public readonly detail = watchReview<ReviewCaseDetail>(() => {
		this.detailAttempt();
		const reader = this.reader;
		const id = this.selectedId();
		return this.available() && reader && id ? (): Observable<ReviewCaseDetail> => reader.detail({ id }) : null;
	}, 'idle');

	public changeScope(scope: ReviewQueueScope): void {
		if (scope === this.scope()) return;
		this.resetQueue();
		this.scope.set(scope);
	}

	public updateSearch(value: string): void {
		this.searchDraft.set(value);
		this.searchError.set(false);
	}

	public submitSearch(event: Event): void {
		event.preventDefault();
		const search = normalizeReviewSearch(
			this.searchDraft(),
			this.searchModeDraft(),
		);
		if (search === null) {
			this.searchError.set(true);
			return;
		}
		this.applySearch(search, search ? this.searchModeDraft() : 'exact');
	}

	public clearSearch(): void {
		this.applySearch('', 'exact');
	}

	public updateSearchMode(value: string): void {
		this.searchModeDraft.set(
			value === 'email-prefix' ? 'email-prefix' : 'exact',
		);
		this.searchError.set(false);
	}

	private applySearch(search: string, mode: ReviewSearchMode): void {
		this.updateSearch(search);
		if (search === this.search() && mode === this.searchMode()) return;
		this.resetQueue();
		this.search.set(search);
		this.searchMode.set(mode);
	}

	private resetQueue(trail: readonly string[] = []): void {
		this.selectedId.set(undefined);
		this.clearNote();
		this.cursorTrail.set(trail);
	}

	public next(): void {
		const listing = this.listing();
		const cursor = listing.state === 'ready' ? listing.value.nextCursor : null;
		const trail = this.cursorTrail();
		if (cursor && !trail.includes(cursor)) this.resetQueue([...trail, cursor]);
	}

	public previous(): void {
		if (this.pageNumber() > 1) this.resetQueue(this.cursorTrail().slice(0, -1));
	}

	public open(id: string): void {
		if (id !== this.selectedId()) this.clearNote();
		this.selectedId.set(id);
	}

	public retryList(): void {
		this.listAttempt.update((current) => current + 1);
	}

	public retryDetail(): void {
		this.detailAttempt.update((current) => current + 1);
	}

	// Only the case that initiated a write may receive its feedback.
	private save(
		id: string, pending: WritableSignal<boolean>, failed: WritableSignal<boolean>,
		command: () => Observable<unknown>, done: () => void,
	): void {
		failed.set(false);
		pending.set(true);
		const current = (): boolean => id === this.selectedId() && this.available();
		defer(command).pipe(
			take(1),
			takeUntilDestroyed(this.destroyRef),
			finalize(() => pending.set(false)),
		).subscribe({
			next: () => { if (current()) done(); },
			error: () => { if (current()) failed.set(true); },
		});
	}

	public appendNote(): void {
		const reader = this.reader;
		const id = this.selectedId();
		const text = this.noteText();
		if (!id || !text || !reader?.appendNote || !this.notesWritable() || this.noteSaving()) return;

		const previous = this.noteIntent;
		const intent = previous?.id === id && previous.text === text
			? previous : { id, text, noteId: crypto.randomUUID() };
		this.noteIntent = intent;
		this.save(id, this.noteSaving, this.noteError,
			() => reader.appendNote?.(intent) ?? of(),
			() => {
				this.note.set('');
				this.noteIntent = null;
				this.retryDetail();
			},
		);
	}

	public updateStatusDraft(value: string): void {
		this.statusDraft.set(this.statusOptions.find((option) => option === value) ?? null);
		this.statusError.set(false);
	}

	public saveStatus(): void {
		const reader = this.reader;
		const id = this.selectedId();
		const current = this.detail();
		const status = this.statusDraft();
		if (!id || !status || !reader?.setStatus || !this.statusWritable()) return;
		if (this.statusSaving() || this.finishNoteFirst() || current.state !== 'ready') return;
		if (current.value.id !== id || current.value.status === status) return;

		this.save(id, this.statusSaving, this.statusError,
			() => reader.setStatus?.({ id, status }) ?? of(),
			() => {
				this.statusDraft.set(null);
				if (this.leavesScope(status)) {
					this.resetQueue();
					this.queueTitle()?.nativeElement.focus();
				}
				this.refreshAfterAction(status === 'resolved'
					? 'Review resolved. Find this case under Resolved or All.'
					: 'Review status updated.');
			},
		);
	}

	public refreshAfterAction(message: string): void {
		this.feedback.set(message);
		this.retryList();
		this.retryDetail();
	}

	private leavesScope(status: ReviewQueueStatus): boolean {
		return this.scope() === (status === 'resolved' ? 'open' : 'resolved');
	}

	private clearNote(): void {
		this.statusDraft.set(null);
		this.noteIntent = null;
		this.feedback.set('');
		this.statusError.set(false);
		this.note.set('');
		this.noteError.set(false);
	}
}
