--------------------------- MODULE CheckIn ---------------------------
EXTENDS Naturals
\* synth: One eligible registration. The two callables may race with a roster update.
\* synth: Roster size increases with each modeled revision. Firestore retries on a stale
\* synth: registration read. The visit, check-in flag and contribution commit together.
CONSTANT RosterLimit
Actors == {"scan", "edit"}
VARIABLES roster, readRoster, visit, flagged, customers, children
vars == <<roster, readRoster, visit, flagged, customers, children>>
NoVisit == [writer |-> "none", roster |-> 0, savedRoster |-> 0]

Init ==
    /\ roster = 1 /\ readRoster = [a \in Actors |-> 0]
    /\ visit = NoVisit /\ flagged = FALSE /\ customers = 0 /\ children = 0

Read(a) ==
    /\ readRoster' = [readRoster EXCEPT ![a] = roster]
    /\ UNCHANGED <<roster, visit, flagged, customers, children>>

ChangeRoster ==
    /\ roster < RosterLimit /\ roster' = roster + 1
    /\ UNCHANGED <<readRoster, visit, flagged, customers, children>>

Commit(a, submittedCount) ==
    /\ readRoster[a] = roster
    /\ visit = NoVisit
    /\ LET count == IF a = "edit" THEN submittedCount ELSE readRoster[a]
        IN /\ visit' = [writer |-> a, roster |-> count, savedRoster |-> roster]
           /\ children' = children + count
    /\ customers' = customers + 1 /\ flagged' = TRUE
    /\ UNCHANGED <<roster, readRoster>>

Next ==
    \/ \E a \in Actors : Read(a)
    \/ ChangeRoster
    \/ \E a \in Actors, n \in 1..RosterLimit : Commit(a, n)

Spec == Init /\ [][Next]_vars
======================================================================
