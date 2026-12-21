import «registrationReceiptPolicy.def»

prove_correct registrationReceiptPolicy by
  velvet_vcgen [registrationReceiptPolicy] with finish [Pure.registrationReceiptPolicy]
