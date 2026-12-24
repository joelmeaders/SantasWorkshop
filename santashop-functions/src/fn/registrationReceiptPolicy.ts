type ReceiptDecision = 'apply' | 'replay' | 'conflict';

//@ ensures (\result === "apply") <==> !hasReceipt
//@ ensures (\result === "replay") <==> (hasReceipt && operationMatches && (!signed || signatureMatches) && succeeded)
//@ ensures (\result === "conflict") <==> (hasReceipt && (!operationMatches || (signed && !signatureMatches) || !succeeded))
export function registrationReceiptPolicy(
	hasReceipt: boolean, operationMatches: boolean, signed: boolean, signatureMatches: boolean, succeeded: boolean,
): ReceiptDecision {
	if (!hasReceipt) return 'apply';
	if (operationMatches && (!signed || signatureMatches) && succeeded) return 'replay';
	return 'conflict';
}
