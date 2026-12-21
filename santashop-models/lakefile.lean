import Lake
open Lake DSL

require LemmaScript from ".pdd-kit/vendor/LemmaScript"

package SantaShopModels where
  packagesDir := ".pdd-kit/vendor/LemmaScript/.lake/packages"

@[default_target]
lean_lib WaitingList where
  srcDir := "src/lib"
  roots := #[
    `«waiting-list-policy.types», `«waiting-list-policy.def», `«waiting-list-policy.proof»,
    `«staff-access-policy.types», `«staff-access-policy.def», `«staff-access-policy.proof»]
