import Lake
open Lake DSL

require LemmaScript from ".pdd-kit/vendor/LemmaScript"

package SantaShopFunctions where
  packagesDir := ".pdd-kit/vendor/LemmaScript/.lake/packages"

@[default_target]
lean_lib WaitingListDelivery where
  srcDir := "src/fn"
  roots := #[
    `«waitingListDelivery.types», `«waitingListDelivery.def», `«waitingListDelivery.proof»,
    `«signupRecovery.types», `«signupRecovery.def», `«signupRecovery.proof»,
    `«registrationReceiptPolicy.types», `«registrationReceiptPolicy.def», `«registrationReceiptPolicy.proof»]

@[default_target]
lean_lib ReviewBlock where
  srcDir := "src/utility"
  roots := #[`«review-block-binding.types», `«review-block-binding.def», `«review-block-binding.proof»]
