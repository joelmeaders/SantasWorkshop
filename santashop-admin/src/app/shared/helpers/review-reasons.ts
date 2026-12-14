import type { RegistrationReviewReasonCode } from '@santashop/models';

export const reasonLabels: Record<RegistrationReviewReasonCode, string> = {
	'duplicate-registration': 'Duplicate registration',
	'both-parents-registered-same-children':
		'Same children registered by both parents',
	'suspected-automated-signup': 'Suspected automated signup',
	'registration-information-unverified':
		'Registration information couldn’t be verified',
	'reviewed-and-cleared': 'Reviewed and cleared',
	'verify-registration': 'Verify registration information',
	'follow-up': 'Follow up on this review',
	'correct-child-information': 'Correct child information',
	'duplicate-child-entry': 'Duplicate child entry',
	'child-removed-in-error': 'Child removed in error',
	'cancellation-requested-by-shopper': 'Cancellation requested by shopper',
	'cancellation-in-error': 'Registration canceled in error',
	'block-in-error': 'Email blocked in error',
};
