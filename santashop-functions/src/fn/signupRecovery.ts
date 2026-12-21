type SignupRecovery = 'expired' | 'reserved' | 'allowed';

//@ ensures (\result === "expired") <==> (attempts < 0 || attempts >= 3 || age < 0 || age >= 1800000)
//@ ensures (\result === "reserved") <==> (0 <= attempts && attempts < 3 && 0 <= age && age < 1800000 && leaseRemaining > 0)
//@ ensures (\result === "allowed") <==> (0 <= attempts && attempts < 3 && 0 <= age && age < 1800000 && leaseRemaining <= 0)
export function signupRecovery(attempts: number, age: number, leaseRemaining: number): SignupRecovery {
	if (attempts < 0 || attempts >= 3 || age < 0 || age >= 1_800_000) return 'expired';
	return leaseRemaining > 0 ? 'reserved' : 'allowed';
}
