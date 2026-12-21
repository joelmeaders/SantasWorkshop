type SendOutcome = 'failed' | 'uncertain';
type Recovery = 'skip' | 'pause' | 'retry';

// A timeout may hide a successful send. Only definite rejections permit recovery.
//@ ensures (\result === "failed") <==> ((400 <= status && status <= 407) || (409 <= status && status <= 499))
//@ ensures status === 408 ==> \result === "uncertain"
export function waitingListSendOutcome(status: number): SendOutcome {
	return status >= 400 && status < 500 && status !== 408 ? 'failed' : 'uncertain';
}

// Campaigns start at one. Only an explicit owner resume advances the generation.
//@ ensures (\result === "skip") <==> (!failed || !retryable)
//@ ensures rejected !== undefined ==> ((\result === "retry") <==> (failed && retryable && 1 <= rejected && rejected < generation))
//@ ensures failed && retryable && (rejected === undefined || rejected < 1 || rejected >= generation) ==> \result === "pause"
export function waitingListRecovery(
	failed: boolean, retryable: boolean, rejected: number | undefined, generation: number,
): Recovery {
	if (!failed || !retryable) return 'skip';
	if (rejected === undefined || rejected < 1 || rejected >= generation) return 'pause';
	return 'retry';
}
