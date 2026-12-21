import { execFileSync } from 'node:child_process';

const policies = [
	'santashop-models/src/lib/waiting-list-policy.ts',
	'santashop-models/src/lib/staff-access-policy.ts',
	'santashop-functions/src/fn/waitingListDelivery.ts',
	'santashop-functions/src/fn/signupRecovery.ts',
	'santashop-functions/src/fn/registrationReceiptPolicy.ts',
	'santashop-functions/src/utility/review-block-binding.ts',
];
const protocols = [
	'santashop-functions/src/fn/YearlyReset.model/MCYearlyReset.tla',
	'santashop-functions/src/fn/RegistrationEmail.model/MCRegistrationEmail.tla',
	'santashop-functions/src/fn/SignupOwnership.model/MCSignupOwnership.tla',
	'santashop-functions/src/fn/CheckIn.model/MCCheckIn.tla',
];

// lsc generates one input at a time. The trust check audits the proofs together.
for (const file of policies)
	execFileSync('lsc', ['gen', '--backend=lean', file], { stdio: 'inherit' });
execFileSync('pdd-kit', ['tool', 'lemmascript', 'trust', ...policies], { stdio: 'inherit' });
for (const model of protocols)
	execFileSync('pdd-kit', ['tool', 'tla', 'tlc', model, '-workers', '2'], { stdio: 'inherit' });
