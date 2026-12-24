export interface ReviewBlockBinding {
	readonly emailKey: string;
	readonly shopperUid: string;
	readonly caseId: string;
	readonly cancellationId: string;
}

//@ ensures \result <==> (active && stored.emailKey === requested.emailKey && stored.shopperUid === requested.shopperUid && stored.caseId === requested.caseId && stored.cancellationId === requested.cancellationId)
export function matchesReviewBlock(
	active: boolean, stored: ReviewBlockBinding, requested: ReviewBlockBinding,
): boolean {
	return active && stored.emailKey === requested.emailKey && stored.shopperUid === requested.shopperUid &&
		stored.caseId === requested.caseId && stored.cancellationId === requested.cancellationId;
}
