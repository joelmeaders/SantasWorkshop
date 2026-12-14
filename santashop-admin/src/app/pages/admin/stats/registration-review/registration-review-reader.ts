import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';
import {
	reviewNoteMaxLength, type ReviewCaseChild, type ReviewCaseEvent, type ReviewCaseRegistration,
	type ReviewListRequest, type ReviewMutationRequest, type ReviewMutationResult, type ReviewQueuePage,
	type ReviewQueueStatus, type ReviewQueueSummary,
} from '@santashop/models';

export {
	normalizeReviewSearch, reviewSearchMaxLength, reviewNoteMaxLength,
	type ReviewCaseChild, type ReviewCaseEvent, type ReviewCaseRegistration, type ReviewChildFields,
	type ReviewListRequest, type ReviewMatchTier, type ReviewMutationAction, type ReviewMutationRequest,
	type ReviewMutationResult, type ReviewQueuePage, type ReviewQueueScope, type ReviewQueueStatus,
	type ReviewQueueSummary, type ReviewSearchMode,
} from '@santashop/models';

export function isRemoved(child: ReviewCaseChild): boolean {
	return child.removed === true || child.enabled === false;
}

export interface ReviewCaseNote {
	readonly id: string;
	readonly author: string;
	readonly at: string;
	readonly text: string;
}

export function normalizeReviewNote(value: string): string | null {
	const text = value.trim();
	return text && text.length <= reviewNoteMaxLength ? text : null;
}

export interface ReviewCaseDetail extends ReviewQueueSummary {
	readonly notes?: readonly ReviewCaseNote[];
	readonly history: readonly ReviewCaseEvent[];
	readonly records?: readonly [
		ReviewCaseRegistration | null,
		ReviewCaseRegistration | null,
	];
}

export interface RegistrationReviewReader {
	list(request: ReviewListRequest): Observable<ReviewQueuePage>;

	detail(request: { readonly id: string }): Observable<ReviewCaseDetail>;

	/** No default writer. A configured adapter must authenticate the reviewer. */
	appendNote?(request: {
		readonly id: string;
		readonly text: string;
		readonly noteId: string;
	}): Observable<ReviewCaseNote>;

	setStatus?(request: {
		readonly id: string;
		readonly status: ReviewQueueStatus;
	}): Observable<ReviewCaseDetail>;

	performAction?(
		request: ReviewMutationRequest,
	): Observable<ReviewMutationResult>;
}

// No default provider. Register the callable adapter only when review is enabled.
export const REGISTRATION_REVIEW_READER =
	new InjectionToken<RegistrationReviewReader>('Registration review reader');

export interface ReviewClaims {
	readonly [claim: string]: unknown;
	readonly owner?: unknown;
	readonly roles?: unknown;
}

export function canReadRegistrationReview(
	claims: ReviewClaims | null | undefined,
): boolean {
	return (
		claims?.owner === true ||
		(Array.isArray(claims?.roles) &&
			claims.roles.includes('admin') &&
			claims.roles.includes('registration-review'))
	);
}
