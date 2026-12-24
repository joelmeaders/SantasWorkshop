import «waiting-list-policy.def»

prove_correct state by
  velvet_vcgen [state] with finish [Pure.state]

prove_correct waitingListPolicy by
  velvet_vcgen [waitingListPolicy] with finish (splits := 24) [Pure.waitingListPolicy, Pure.state]
