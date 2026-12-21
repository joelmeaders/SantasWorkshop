--------------------- MODULE MCSignupOwnership ---------------------
EXTENDS SignupOwnership

CompletionIsAtomic == qrReady = (completedBy # 0) /\ (qrReady => owner = 0 /\ ~leaseLive)
CompletionIsStable == [][completedBy # 0 => completedBy' = completedBy]_vars
OnlyOwnerFinalizes == [][completedBy' # completedBy =>
    owner = completedBy' /\ original /\ phase[owner] = "finalize"
    /\ phase'[owner] \in {"done", "reconcile"}]_vars
OnlyOwnerReleases == [][owner # 0 /\ owner' = 0 /\ completedBy' = completedBy =>
    phase[owner] = "reconcile" /\ phase'[owner] = "unavailable" /\ completedBy = 0]_vars
FreshReservation == [][owner' # 0 /\ owner' # owner =>
    ~leaseLive /\ ageAllowed /\ completedBy = 0 /\ owner' = attempt + 1
    /\ owner' <= MaxAttempts /\ attempt' = owner' /\ leaseLive']_vars
LostReplyReconciles == [][\A t \in Tokens :
    phase[t] = "reconcile" /\ completedBy # 0 /\ phase'[t] # "reconcile" =>
    phase'[t] = "done" /\ completedBy' = completedBy /\ owner' = owner]_vars
====================================================================
