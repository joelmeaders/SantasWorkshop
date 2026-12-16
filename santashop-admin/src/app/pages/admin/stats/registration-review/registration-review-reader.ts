import { DestroyRef, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { defer, finalize, take, type Observable, type Subscription } from 'rxjs';
import type {
	ReviewCase, ReviewCaseChild, ReviewCaseResponse, ReviewListRequest, ReviewMutationRequest,
	ReviewMutationResult, ReviewNote, ReviewNoteRequest, ReviewQueuePage, ReviewStatusRequest,
} from '@santashop/models';

export {
	normalizeReviewSearch, reviewSearchMaxLength, reviewNoteMaxLength, normalizeReviewNote, reviewStatuses,
	type ReviewNoteRequest,
	type ReviewCaseChild, type ReviewCaseEvent, type ReviewCaseRegistration, type ReviewChildFields,
	type ReviewListRequest, type ReviewMatchTier, type ReviewMutationAction, type ReviewMutationRequest,
	type ReviewMutationResult, type ReviewQueuePage, type ReviewQueueScope, type ReviewQueueStatus,
	type ReviewQueueSummary, type ReviewSearchMode,
} from '@santashop/models';

export function isRemoved(child: ReviewCaseChild): boolean {
	return child.removed === true || child.enabled === false;
}

export type ReviewCaseNote = Omit<ReviewNote, 'actorUid'> & { readonly author: string };

export interface ReviewCaseDetail extends ReviewCase {
	readonly notes?: readonly ReviewCaseNote[];
	readonly records?: ReviewCaseResponse['registrationDetails'];
}

export interface RegistrationReviewReader {
	list(request: ReviewListRequest): Observable<ReviewQueuePage>;
	detail(request: { readonly id: string }): Observable<ReviewCaseDetail>;
	appendNote?(request: ReviewNoteRequest): Observable<ReviewCaseNote>;
	setStatus?(request: ReviewStatusRequest): Observable<ReviewCaseDetail>;
	performAction?(request: ReviewMutationRequest): Observable<ReviewMutationResult>;
}

// No default provider. Register the callable adapter only when review is enabled.
export const REGISTRATION_REVIEW_READER =
	new InjectionToken<RegistrationReviewReader>('Registration review reader');

export { canManageRegistrationReviewToken as canReadRegistrationReview, type StaffClaims as ReviewClaims } from '@santashop/models';

// Leaving a case detaches its receipts, including when the same case is reopened.
export class ReviewWrite {
	private readonly destroyRef = inject(DestroyRef);
	private receipt?: Subscription;
	public readonly pending = signal(false);

	public run<T>(request: () => Observable<T>, next: (result: T) => void, error: (reason: unknown) => void): void {
		if (this.pending()) return;
		this.pending.set(true);
		this.receipt = defer(request).pipe(
			take(1), takeUntilDestroyed(this.destroyRef), finalize(() => this.pending.set(false)),
		).subscribe({ next, error });
	}

	public reset(): void {
		this.receipt?.unsubscribe();
	}
}
