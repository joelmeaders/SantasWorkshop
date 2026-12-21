import «waitingListDelivery.def»

prove_correct waitingListSendOutcome by
  velvet_vcgen [waitingListSendOutcome] with finish [Pure.waitingListSendOutcome]

prove_correct waitingListRecovery by
  velvet_vcgen [waitingListRecovery] <;> cases ‹Option Int› <;> grind [Pure.waitingListRecovery]
