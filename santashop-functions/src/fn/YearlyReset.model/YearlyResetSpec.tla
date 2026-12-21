----------------------- MODULE YearlyResetSpec -----------------------
EXTENDS Naturals
CONSTANT N
VARIABLES record, owner, expired, verified, worker, pc
vars == <<record, owner, expired, verified, worker, pc>>
Ids == 1..N
TerminalStates == {"done", "timeout", "cancelled"}

\* Deletion requires a verified backup and a durable purge marker.
Authorized == pc = "delete" => (worker \in verified /\ record[worker] = "marked")
\* Every active attempt owns the yearly-reset lock, including a resumed purge.
Owned == pc # "idle" => owner = worker
\* An existing purge marker cannot send the worker back into backup polling.
Resume == pc = "backup" => record[worker] # "marked"
\* Only a timely backup response may authorize a new purge or a continuation.
Timely == [][((pc = "backup" /\ pc' = "persist") \/
              (pc = "schedule" /\ pc' = "idle")) => worker \notin expired]_vars
\* Terminal redelivery cannot restart a reset.
TerminalStable == [][\A i \in Ids : record[i] \in TerminalStates => record'[i] = record[i]]_vars
\* A lost acknowledgement can only cancel an unclaimed request.
QueuedOnly == [][\A i \in Ids : record'[i] = "cancelled" =>
    record[i] \in {"queued", "cancelled"}]_vars
\* Only the owning worker, terminal cleanup or launch cancellation can release a lock.
Matched == [][(owner # 0 /\ owner' # owner) =>
    (owner' = 0 /\ (owner = worker \/ record[owner] \in TerminalStates
     \/ (record[owner] = "queued" /\ record'[owner] = "cancelled")))]_vars
======================================================================
