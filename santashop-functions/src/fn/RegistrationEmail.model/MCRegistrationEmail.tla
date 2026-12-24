------------------- MODULE MCRegistrationEmail -------------------
EXTENDS RegistrationEmail

OneProviderCall == sends <= 1
KnownAcceptanceBlocksRecovery == [][recovered' /\ ~recovered => ~accepted]_vars
UncertainRecoveryNeedsAcknowledgement == [][(recovered' /\ ~recovered /\ (uncertain \/ state = "sending")) =>
    recoveryAcknowledged']_vars
PendingRecoveryNeedsExpiry == [][recovered' /\ ~recovered /\ state # "failed" => eventExpired]_vars
Budget == attempt <= MaxAttempts
DeletedStaysDeleted == [][state = "deleted" => state' = "deleted"]_vars
OnlyCurrentPreparationSends == [][authorized' # 0 /\ authorized = 0 =>
    state = "preparing" /\ state' = "sending" /\ authorized' = attempt]_vars
==================================================================
