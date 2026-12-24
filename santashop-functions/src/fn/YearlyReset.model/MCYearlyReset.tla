------------------------ MODULE MCYearlyReset ------------------------
EXTENDS YearlyReset
Goal == INSTANCE YearlyResetSpec
Authorized == Goal!Authorized
Owned == Goal!Owned
Resume == Goal!Resume
Timely == Goal!Timely
TerminalStable == Goal!TerminalStable
QueuedOnly == Goal!QueuedOnly
Matched == Goal!Matched
======================================================================
