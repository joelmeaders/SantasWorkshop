import «review-block-binding.def»

prove_correct matchesReviewBlock by
  velvet_vcgen [matchesReviewBlock] with finish [Pure.matchesReviewBlock]
