import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';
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
