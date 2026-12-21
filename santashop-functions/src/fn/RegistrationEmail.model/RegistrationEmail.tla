-------------------- MODULE RegistrationEmail --------------------
EXTENDS Naturals
\* synth: One original queue ID. Each reservation has a fresh attempt number.
\* synth: Eligibility and operator permission hold. Recovery is past the event budget,
\* synth: or after a failed send. A deleted original ID is never reused by an external writer.
CONSTANT MaxAttempts
VARIABLES state, attempt, expired, authorized, sends, accepted, uncertain, recovered
vars == <<state, attempt, expired, authorized, sends, accepted, uncertain, recovered>>

Init ==
    /\ state = "queued" /\ attempt = 0 /\ expired = FALSE
    /\ authorized = 0 /\ sends = 0 /\ accepted = FALSE
    /\ uncertain = FALSE /\ recovered = FALSE

Reserve ==
    /\ state = "queued" \/ (state = "preparing" /\ expired)
    /\ ~accepted /\ attempt < MaxAttempts
    /\ state' = "preparing" /\ attempt' = attempt + 1 /\ expired' = FALSE
    /\ UNCHANGED <<authorized, sends, accepted, uncertain, recovered>>

Expire ==
    /\ state = "preparing" /\ ~expired
    /\ expired' = TRUE
    /\ UNCHANGED <<state, attempt, authorized, sends, accepted, uncertain, recovered>>

PreparationFailed(token) ==
    /\ state = "preparing" /\ token = attempt
    /\ state' \in IF attempt < MaxAttempts THEN {"queued", "failed"} ELSE {"failed"}
    /\ UNCHANGED <<attempt, expired, authorized, sends, accepted, uncertain, recovered>>

ClaimSend(token) ==
    /\ state = "preparing" /\ token = attempt /\ ~accepted
    /\ state' = "sending" /\ authorized' = token
    /\ UNCHANGED <<attempt, expired, sends, accepted, uncertain, recovered>>

Send ==
    /\ authorized # 0
    /\ sends' = sends + 1 /\ authorized' = 0
    /\ UNCHANGED <<state, attempt, expired, accepted, uncertain, recovered>>

PersistAcceptance ==
    /\ state = "sending" /\ authorized = 0 /\ sends > 0
    /\ state' = "accepted" /\ accepted' = TRUE
    /\ UNCHANGED <<attempt, expired, authorized, sends, uncertain, recovered>>

MarkSent ==
    /\ state = "accepted"
    /\ state' = "sent"
    /\ UNCHANGED <<attempt, expired, authorized, sends, accepted, uncertain, recovered>>

ProviderFailure(knownRejection) ==
    /\ state = "sending" /\ authorized = 0 /\ sends > 0
    /\ state' = "failed" /\ uncertain' = ~knownRejection
    /\ UNCHANGED <<attempt, expired, authorized, sends, accepted, recovered>>

Recover(acknowledged) ==
    /\ state \in {"failed", "sending"} /\ authorized = 0 /\ ~accepted
    /\ (~uncertain /\ state # "sending") \/ acknowledged
    /\ ~recovered
    /\ state' = "superseded" /\ recovered' = TRUE
    /\ UNCHANGED <<attempt, expired, authorized, sends, accepted, uncertain>>

Delete ==
    /\ state # "deleted" /\ state' = "deleted"
    /\ UNCHANGED <<attempt, expired, authorized, sends, accepted, uncertain, recovered>>

Next ==
    \/ Reserve \/ Expire \/ Send \/ PersistAcceptance \/ MarkSent \/ Delete
    \/ \E token \in 1..MaxAttempts : ClaimSend(token) \/ PreparationFailed(token)
    \/ \E flag \in BOOLEAN : ProviderFailure(flag) \/ Recover(flag)
    \/ UNCHANGED vars

Spec == Init /\ [][Next]_vars
==================================================================
