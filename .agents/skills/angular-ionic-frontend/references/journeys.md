# Playwright and Firebase

Choose a journey when the observable result depends on routing, identity or an integrated service. Keep isolated rendering checks in [Storybook](storybook.md).

## Establish the target

Read the project's browser safety procedure, emulator guide, package scripts, Playwright projects, and fixture definitions. Confirm the browser, emulator CLI, fixture endpoints, and readiness probe use the same disposable project. Never point emulator cleanup or seeding at a deployed endpoint. Keep external email and other live integrations disabled.

Use the project runner to prepare shared libraries, browser configuration, and Functions. Verify a callable responds before seeding. A readiness probe can clear data. Avoid probing during a journey. Run suites sequentially when they share a port or mutable emulator state.

## Prove the journey

1. Use the project's extended test fixture. Reset only verified disposable data, seed minimal state, and isolate Storage paths outside the cleanup scope.
2. Seed emulator identities and claims, then sign in through the UI. Exercise allowed and denied roles. Keep direct token checks in explicit rules tests.
3. Locate the active form or dialog and choose controls by role, name, and relevant state. For Ionic, use the native input when needed and blur if the control commits on change.
4. Align browser and server clocks before navigation for time-sensitive flows. Verify business dates from a different browser timezone.
5. Wait for a visible outcome or poll a domain result. Verify persistence after navigation, reload, or another session when that is the contract. Firebase listeners can prevent network idle.

## Diagnose failures

Check the selected browser project, service endpoints, loaded Functions, generated configuration, seed order, and token claims before changing assertions. Inspect the trace and screenshot for overlays, duplicate disabled fields, and pending writes. Reproduce the individual test, then run the containing journey suite. Keep retries and isolation settings intact. Stop only processes you started and restore generated configuration without overwriting existing work.
