import «staff-access-policy.def»

prove_correct staffAdmin by
  velvet_vcgen [staffAdmin] with finish [Pure.staffAdmin]

prove_correct staffCheckIn by
  velvet_vcgen [staffCheckIn] with finish [Pure.staffCheckIn, Pure.staffAdmin]

prove_correct staffReview by
  velvet_vcgen [staffReview] with finish [Pure.staffReview]
