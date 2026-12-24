---------------------- MODULE SignupOwnership ----------------------
EXTENDS Naturals
\* One authenticated signup intent. Each accepted reservation receives a fresh token.
\* Clock actions represent lease and age boundaries, and Firestore transactions are atomic.
\* QR creation is abstracted as a result. This model covers ownership of the status
\* transaction, including workers still in flight when a successor is admitted.
CONSTANT MaxAttempts
Tokens == 1..MaxAttempts
VARIABLES attempt, owner, leaseLive, ageAllowed, phase, original, completedBy, qrReady
vars == <<attempt, owner, leaseLive, ageAllowed, phase, original, completedBy, qrReady>>

Init ==
    /\ attempt = 0 /\ owner = 0 /\ leaseLive = FALSE /\ ageAllowed = TRUE
    /\ phase = [t \in Tokens |-> "new"] /\ original = TRUE
    /\ completedBy = 0 /\ qrReady = FALSE

\* The claim transaction is allowed only inside the attempt and age budgets and
\* outside the live lease. Completing an older claim does not increment attempt.
Reserve ==
    /\ completedBy = 0 /\ original /\ ageAllowed /\ attempt < MaxAttempts
    /\ ~leaseLive
    /\ attempt' = attempt + 1 /\ owner' = attempt + 1 /\ leaseLive' = TRUE
    /\ phase' = [phase EXCEPT ![attempt + 1] = "working"]
    /\ UNCHANGED <<ageAllowed, original, completedBy, qrReady>>

ExpireLease ==
    /\ leaseLive /\ leaseLive' = FALSE
    /\ UNCHANGED <<attempt, owner, ageAllowed, phase, original, completedBy, qrReady>>

ExpireAge ==
    /\ ageAllowed /\ ageAllowed' = FALSE
    /\ UNCHANGED <<attempt, owner, leaseLive, phase, original, completedBy, qrReady>>

ReplaceRegistration ==
    /\ original /\ original' = FALSE
    /\ UNCHANGED <<attempt, owner, leaseLive, ageAllowed, phase, completedBy, qrReady>>

QrCreated(t) ==
    /\ phase[t] = "working" /\ phase' = [phase EXCEPT ![t] = "finalize"]
    /\ UNCHANGED <<attempt, owner, leaseLive, ageAllowed, original, completedBy, qrReady>>

WorkFailed(t) ==
    /\ phase[t] \in {"working", "finalize"}
    /\ phase' = [phase EXCEPT ![t] = "reconcile"]
    /\ UNCHANGED <<attempt, owner, leaseLive, ageAllowed, original, completedBy, qrReady>>

\* Finalization reads both the intent token and the registration before updating.
Finalize(t, lostReply) ==
    /\ phase[t] = "finalize" /\ owner = t /\ original
    /\ completedBy' = t /\ qrReady' = TRUE /\ owner' = 0 /\ leaseLive' = FALSE
    /\ phase' = [phase EXCEPT ![t] = IF lostReply THEN "reconcile" ELSE "done"]
    /\ UNCHANGED <<attempt, ageAllowed, original>>

\* A completion receipt settles a lost response even if a different token wrote
\* it. Otherwise the failing worker may only release its own lease.
Reconcile(t) ==
    /\ phase[t] = "reconcile"
    /\ IF completedBy # 0
       THEN /\ phase' = [phase EXCEPT ![t] = "done"]
            /\ UNCHANGED <<owner, leaseLive>>
       ELSE /\ phase' = [phase EXCEPT ![t] = "unavailable"]
            /\ owner' = IF owner = t THEN 0 ELSE owner
            /\ leaseLive' = IF owner = t THEN FALSE ELSE leaseLive
    /\ UNCHANGED <<attempt, ageAllowed, original, completedBy, qrReady>>

Next ==
    \/ Reserve \/ ExpireLease \/ ExpireAge \/ ReplaceRegistration
    \/ \E t \in Tokens : QrCreated(t) \/ WorkFailed(t) \/ Reconcile(t)
                         \/ \E lostReply \in BOOLEAN : Finalize(t, lostReply)
    \/ UNCHANGED vars

Spec == Init /\ [][Next]_vars
====================================================================
