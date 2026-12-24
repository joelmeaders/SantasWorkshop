interface WaitingListFacts {
	hasRegistration: boolean;
	submitted: boolean;
	checkedIn: boolean;
	hasAppointment: boolean;
	active: boolean;
	joiningEnabled: boolean;
	hasCapacity: boolean;
}

type WaitingListReason =
	| 'eligible'
	| 'joined'
	| 'disabled'
	| 'registered'
	| 'appointment-selected'
	| 'capacity-available'
	| 'account-unavailable';

export interface WaitingListState {
	active: boolean;
	canJoin: boolean;
	reason: WaitingListReason;
}

//@ ensures \result.reason === reason
//@ ensures \result.active <==> (reason === "joined")
//@ ensures \result.canJoin <==> (reason === "eligible")
function state(reason: WaitingListReason): WaitingListState {
	return { reason, active: reason === 'joined', canJoin: reason === 'eligible' };
}

//@ ensures !facts.hasRegistration ==> \result.reason === "account-unavailable"
//@ ensures facts.hasRegistration && (facts.submitted || facts.checkedIn) ==> \result.reason === "registered"
//@ ensures facts.hasRegistration && !facts.submitted && !facts.checkedIn && facts.hasAppointment ==> \result.reason === "appointment-selected"
//@ ensures facts.hasRegistration && !facts.submitted && !facts.checkedIn && !facts.hasAppointment && facts.active ==> \result.reason === "joined"
//@ ensures facts.hasRegistration && !facts.submitted && !facts.checkedIn && !facts.hasAppointment && !facts.active && !facts.joiningEnabled ==> \result.reason === "disabled"
//@ ensures facts.hasRegistration && !facts.submitted && !facts.checkedIn && !facts.hasAppointment && !facts.active && facts.joiningEnabled && facts.hasCapacity ==> \result.reason === "capacity-available"
//@ ensures (\result.reason === "eligible") <==> (facts.hasRegistration && !facts.submitted && !facts.checkedIn && !facts.hasAppointment && !facts.active && facts.joiningEnabled && !facts.hasCapacity)
//@ ensures \result.active <==> (\result.reason === "joined")
//@ ensures \result.canJoin <==> (\result.reason === "eligible")
export function waitingListPolicy(facts: WaitingListFacts): WaitingListState {
	if (!facts.hasRegistration) return state('account-unavailable');
	if (facts.submitted || facts.checkedIn) return state('registered');
	if (facts.hasAppointment) return state('appointment-selected');
	if (facts.active) return state('joined');
	if (!facts.joiningEnabled) return state('disabled');
	return state(facts.hasCapacity ? 'capacity-available' : 'eligible');
}
