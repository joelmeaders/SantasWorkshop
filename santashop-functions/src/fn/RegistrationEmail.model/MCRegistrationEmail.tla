------------------- MODULE MCRegistrationEmail -------------------
EXTENDS RegistrationEmail

OneProviderCall == sends <= 1
KnownAcceptanceBlocksRecovery == accepted => ~recovered
Budget == attempt <= MaxAttempts
DeletedStaysDeleted == [][state = "deleted" => state' = "deleted"]_vars
OnlyCurrentPreparationSends == [][authorized' # 0 /\ authorized = 0 =>
    state = "preparing" /\ state' = "sending" /\ authorized' = attempt]_vars
==================================================================
