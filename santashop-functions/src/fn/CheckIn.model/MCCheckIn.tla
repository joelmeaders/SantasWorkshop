-------------------------- MODULE MCCheckIn --------------------------
EXTENDS CheckIn
\* A visit contributes one customer and its own roster exactly once.
CountsMatchVisit ==
    IF visit = NoVisit THEN customers = 0 /\ children = 0 /\ ~flagged
    ELSE customers = 1 /\ children = visit.roster /\ flagged
\* Plain scans use the roster persisted when their transaction commits.
ScanUsesSavedRoster == visit.writer = "scan" => visit.roster = visit.savedRoster
\* Retrying the scanner cannot replace an existing visit.
ImmutableVisit == [][visit # NoVisit => visit' = visit]_vars
======================================================================
