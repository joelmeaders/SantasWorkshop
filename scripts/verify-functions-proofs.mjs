import { execFileSync } from 'node:child_process';

const policies = [
	'santashop-models/src/lib/waiting-list-policy.ts',
	'santashop-functions/src/fn/waitingListDelivery.ts',
];
const reset = 'santashop-functions/src/fn/YearlyReset.model/MCYearlyReset.tla';

// lsc generates one input at a time. The trust check audits the proofs together.
for (const file of policies)
	execFileSync('lsc', ['gen', '--backend=lean', file], { stdio: 'inherit' });
execFileSync('pdd-kit', ['tool', 'lemmascript', 'trust', ...policies], { stdio: 'inherit' });
execFileSync('pdd-kit', ['tool', 'tla', 'tlc', reset, '-workers', '2'], { stdio: 'inherit' });
