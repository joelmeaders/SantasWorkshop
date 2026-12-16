import { emailMaxLength, isEmailAddress } from './email-address';
import type { REGISTRATION_REVIEW_REASON_CODES } from './registration-review-reasons';

export type ReviewSearchMode = 'exact' | 'email-prefix';
export type ReviewQueueScope = 'open' | 'resolved' | 'all';
export const reviewStatuses = ['new', 'pending-shopper-response', 'hold', 'resolved'] as const;
export type ReviewQueueStatus = (typeof reviewStatuses)[number];
export const reviewTiers = ['strict', 'balanced', 'broader', 'partial-roster'] as const;
export type ReviewMatchTier = (typeof reviewTiers)[number];

export interface ReviewQueueSummary {
	readonly id: string;
	readonly season: number;
	readonly registrations: readonly [string, string];
	readonly tier: ReviewMatchTier;
	readonly evidence: {
		readonly firstNameMatches: number;
		readonly exactDateMatches: number;
		readonly fullNameMatches: number;
		readonly dobConflicts: number;
		readonly missingDobComparisons: number;
		readonly sameAdultName: boolean;
		readonly reliableContact: boolean;
		readonly sameZip: boolean;
		readonly rosterSizes: readonly [number, number];
	};
	readonly status: ReviewQueueStatus;
	readonly lastActionAt: string;
}

export type ReviewCaseEvent =
	| { readonly type: 'flagged'; readonly at: string }
	| { readonly type: 'action-taken'; readonly at: string; readonly actorUid: string;
			readonly action: ReviewMutationAction; readonly registrationId: string }
	| { readonly type: 'status-changed'; readonly at: string; readonly actorUid: string;
			readonly from: ReviewQueueStatus; readonly to: ReviewQueueStatus };

export interface ReviewCase extends ReviewQueueSummary {
	readonly history: readonly ReviewCaseEvent[];
}

export interface ReviewNoteRequest {
	readonly id: string;
	readonly text: string;
	readonly noteId: string;
}

export interface ReviewStatusRequest {
	readonly id: string;
	readonly status: ReviewQueueStatus;
}

export interface ReviewNote {
	readonly id: string;
	readonly text: string;
	readonly actorUid: string;
	readonly at: string;
}

export interface ReviewCaseWithNotes extends ReviewCase {
	readonly notes: readonly ReviewNote[];
}

export interface ReviewCaseResponse<T extends ReviewCaseRegistration = ReviewCaseRegistration> extends ReviewCaseWithNotes {
	readonly registrationDetails: readonly [T | null, T | null];
}

export type ReviewMutationAction = keyof typeof REGISTRATION_REVIEW_REASON_CODES;

export interface ReviewChildFields {
	readonly firstName: string;
	readonly lastName: string;
	readonly birthDate: string;
}
export interface ReviewCaseChild extends Partial<ReviewChildFields> {
	readonly id?: string;
	readonly childIndex?: number;
	readonly name: string;
	readonly birthDate: string;
	readonly gift?: string;
	readonly enabled?: boolean;
	readonly removed?: boolean;
}

export interface ReviewCaseRegistration {
	readonly id: string;
	readonly name: string;
	readonly email: string;
	readonly appointment: string;
	readonly submitted?: string;
	readonly expectedRevision?: string;
	readonly canceled?: boolean;
	readonly checkedIn?: boolean;
	readonly accessDisabled?: boolean;
	readonly blacklisted?: boolean;
	readonly blockOperationPhase?:
		'applying' | 'failed' | 'confirmed' | 'cleared';
	readonly availableActions?: readonly string[];
	readonly children: readonly ReviewCaseChild[];
}
export interface ReviewMutationRequest {
	readonly caseId: string;
	readonly registrationId: string;
	readonly expectedRevision: string;
	readonly mutationId: string;
	readonly action: ReviewMutationAction;
	readonly reason: string;
	readonly notification?: {
		readonly recipient: string;
		readonly customMessage?: string;
	};
	readonly childIndex?: number;
	readonly child?: ReviewChildFields;
}
export interface ReviewMutationResult {
	readonly action: ReviewMutationAction;
	readonly registrationId: string;
	readonly notification: 'not-requested' | 'queued';
	readonly authAccess?: 'disabled-and-revoked' | 'requires-manual-review';
}

export interface ReviewQueuePage {
	readonly cases: readonly ReviewQueueSummary[];
	readonly nextCursor: string | null;
}

export interface ReviewListRequest {
	readonly scope: ReviewQueueScope;
	readonly limit: number;
	readonly after?: string;
	/** Exact case ID, registration reference, or adult email address; applied before pagination. */
	readonly search?: string;
	readonly searchMode?: ReviewSearchMode;
}

export const reviewSearchMaxLength = emailMaxLength;
export const reviewNoteMaxLength = 1_000;

export function normalizeReviewNote(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const text = value.replace(/\r\n?/gu, '\n').trim();
	return text.length <= reviewNoteMaxLength &&
		/[\p{L}\p{N}\p{S}]/u.test(text) &&
		!/(?![\n\t])\p{Cc}/u.test(text)
		? text
		: null;
}

export function normalizeReviewSearch(value: string, mode: ReviewSearchMode = 'exact'): string | null {
	const search = value.trim();
	if (!search) return '';
	const email = search.toLowerCase();
	if (mode === 'email-prefix') {
		return email.length >= 3 && email.length <= reviewSearchMaxLength &&
			/^[a-z0-9][a-z0-9._+@-]*$/u.test(email) && email.indexOf('@') === email.lastIndexOf('@')
			? email : null;
	}
	if (search.includes('@')) return isEmailAddress(email) ? email : null;
	return /^[A-Za-z0-9_-]{1,80}$/u.test(search) ? search : null;
}
