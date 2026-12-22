-------------------- MODULE RegistrationEmail --------------------
EXTENDS Naturals
\* synth: One original queue ID. Each reservation has a fresh attempt number.
\* synth: Eligibility and permission hold. The recovery child is represented by
\* synth: its reservation on the original. Provider calls are counted per original ID.
\* synth: An admitted trigger can continue during event expiry. Deleted IDs are not reused.
\* synth: Imported legacy acceptance predates the calls counted in sends.
CONSTANT MaxAttempts
VARIABLES state, attempt, expired, eventExpired, authorized, sends, pendingReply,
          accepted, uncertain, recovered, recoveryAcknowledged
vars == <<state, attempt, expired, eventExpired, authorized, sends, pendingReply,
          accepted, uncertain, recovered, recoveryAcknowledged>>

Init ==
    /\ state = "queued" /\ attempt = 0 /\ expired = FALSE
    /\ authorized = 0 /\ sends = 0 /\ accepted = FALSE
    /\ eventExpired = FALSE /\ pendingReply = FALSE
    /\ uncertain = FALSE /\ recovered = FALSE /\ recoveryAcknowledged = FALSE

Reserve ==
    /\ state = "queued" \/ (state = "preparing" /\ expired)
    /\ ~accepted /\ attempt < MaxAttempts
    /\ state' = "preparing" /\ attempt' = attempt + 1 /\ expired' = FALSE
    /\ UNCHANGED <<eventExpired, authorized, sends, pendingReply, accepted, uncertain, recovered, recoveryAcknowledged>>

Expire ==
    /\ state = "preparing" /\ ~expired
    /\ expired' = TRUE
    /\ UNCHANGED <<state, attempt, eventExpired, authorized, sends, pendingReply, accepted, uncertain, recovered, recoveryAcknowledged>>

ExpireEvent ==
    /\ ~eventExpired /\ eventExpired' = TRUE
    /\ UNCHANGED <<state, attempt, expired, authorized, sends, pendingReply, accepted, uncertain, recovered, recoveryAcknowledged>>

PreparationFailed(token) ==
    /\ state = "preparing" /\ token = attempt
    /\ state' \in IF attempt < MaxAttempts THEN {"queued", "failed"} ELSE {"failed"}
    /\ UNCHANGED <<attempt, expired, eventExpired, authorized, sends, pendingReply, accepted, uncertain, recovered, recoveryAcknowledged>>

ClaimSend(token) ==
    /\ state = "preparing" /\ token = attempt /\ ~accepted
    /\ state' = "sending" /\ authorized' = token
    /\ UNCHANGED <<attempt, expired, eventExpired, sends, pendingReply, accepted, uncertain, recovered, recoveryAcknowledged>>

Send ==
    /\ authorized # 0
    /\ sends' = sends + 1 /\ authorized' = 0 /\ pendingReply' = TRUE
    /\ UNCHANGED <<state, attempt, expired, eventExpired, accepted, uncertain, recovered, recoveryAcknowledged>>

HoldForReview ==
    /\ state = "sending" /\ ~accepted /\ uncertain' = TRUE
    /\ UNCHANGED <<state, attempt, expired, eventExpired, authorized, sends, pendingReply, accepted, recovered, recoveryAcknowledged>>

ObserveLegacyAcceptance ==
    /\ state = "queued" /\ attempt = 0 /\ ~accepted /\ accepted' = TRUE
    /\ UNCHANGED <<state, attempt, expired, eventExpired, authorized, sends, pendingReply, uncertain, recovered, recoveryAcknowledged>>

PersistAcceptance ==
    /\ state \in {"sending", "superseded"} /\ pendingReply
    /\ state' = "accepted" /\ accepted' = TRUE /\ pendingReply' = FALSE
    /\ UNCHANGED <<attempt, expired, eventExpired, authorized, sends, uncertain, recovered, recoveryAcknowledged>>

MarkSent ==
    /\ accepted /\ state \in {"queued", "accepted"}
    /\ state' = "sent" /\ uncertain' = FALSE
    /\ UNCHANGED <<attempt, expired, eventExpired, authorized, sends, pendingReply, accepted, recovered, recoveryAcknowledged>>

ProviderFailure(knownRejection) ==
    /\ state \in {"sending", "superseded"} /\ pendingReply
    /\ state' = "failed" /\ uncertain' = (uncertain \/ ~knownRejection) /\ pendingReply' = FALSE
    /\ UNCHANGED <<attempt, expired, eventExpired, authorized, sends, accepted, recovered, recoveryAcknowledged>>

Recover(acknowledged) ==
    /\ state = "failed" \/ (eventExpired /\ state \in {"queued", "preparing", "sending"})
    /\ ~accepted
    /\ (~uncertain /\ state # "sending") \/ acknowledged
    /\ ~recovered
    /\ state' = "superseded" /\ recovered' = TRUE /\ recoveryAcknowledged' = acknowledged
    /\ UNCHANGED <<attempt, expired, eventExpired, authorized, sends, pendingReply, accepted, uncertain>>

Delete ==
    /\ state # "deleted" /\ state' = "deleted"
    /\ UNCHANGED <<attempt, expired, eventExpired, authorized, sends, pendingReply, accepted, uncertain, recovered, recoveryAcknowledged>>

Next ==
    \/ Reserve \/ Expire \/ ExpireEvent \/ Send \/ HoldForReview \/ ObserveLegacyAcceptance
    \/ PersistAcceptance \/ MarkSent \/ Delete
    \/ \E token \in 1..MaxAttempts : ClaimSend(token) \/ PreparationFailed(token)
    \/ \E flag \in BOOLEAN : ProviderFailure(flag) \/ Recover(flag)
    \/ UNCHANGED vars

Spec == Init /\ [][Next]_vars
==================================================================
