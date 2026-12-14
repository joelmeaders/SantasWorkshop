# Test coverage

[Choose a layer](#choose-a-layer) · [Write a property](#write-a-property) · [Run checks](#run-checks) · [Compare coverage](#compare-coverage) · [Integration limits](#integration-and-environment-limits)

## Choose a layer

Start with the failure a user would notice. A single feature can need several
layers when each protects a different contract.

| Failure to catch | Where to test it | Example |
| --- | --- | --- |
| A rule fails for some inputs or event orders | Vitest and fast-check | Both appointment pickers agree on eligible slots around the current instant |
| A rendered control misbehaves | [Storybook](storybook.md) interaction, accessibility, or visual check | A language switch loses the pending role choice |
| A callable makes the wrong decision | Functions unit test with controlled dependencies | A repeated mutation changes the outcome |
| A write, trigger, or rule fails across services | Functions integration or emulator rules test | A denied write changes a protected record |
| A real journey breaks across screens, accounts, or services | [Playwright E2E](testing/e2e.md) | A selected appointment changes day between booking and confirmation |

Keep unit tests on TypeScript logic. Headless Chromium is the Angular runner.
Do not query a fixture, inspect markup, click controls, or substitute fake UI
elements. Inject services directly. For Angular-managed signal inputs, use
[`createComponentWithoutTemplate`](../test-helpers/vitest.ts) and assert public
state or outputs. Test observable behavior such as stale responses being ignored
after sign-out. Avoid assertions about framework internals or component creation.

Protect existing E2E journeys. When retiring a UI unit test, identify its unique
failure, extend an existing story if needed, and run the replacement before
removing the old assertion. Keep integrated coverage for the real handoff.

## Write a property

1. Express the invariant in domain terms. Use an independent expectation such as a round trip, preservation of identity, or agreement between two public entry points.
2. Generate realistic values and transitions. Include meaningful boundaries such as missing reservations, an exact expiration instant, or a changed user ID. Keep important regressions as explicit `examples` so they always run.
3. Use `fc.assert(fc.property(...))` for synchronous rules. Await `fc.assert(fc.asyncProperty(...))` for async work. Reset subjects, clocks, and spies between generated cases, including during shrinking.
4. On failure, replay the reported `seed` and `path` in the same property. Retain the minimized counterexample when it captures a distinct risk. Keep a focused example for a specific failure sequence when generation adds no useful variation.

See [appointment availability](../santashop-app/src/app/features/pre-registration/appointment-availability.spec.ts) for generated schedules and [bootstrap checks](../test-helpers/bootstrap.ts) for shared URL properties.

## Run checks

Use `pnpm install` and install Chromium once with `pnpm run test:browser:setup`.
Run `pnpm run storybook:prepare` to build the shared models and core before app
or admin tests. Read the [browser procedure](browser-flow-testing.md) before
testing against Firebase.

The repository validates the customer app, admin app, shared core, models,
Functions, and emulator browser workflows. Test counts and coverage percentages
come from the report for the revision under test rather than a stored snapshot.

| Area | Command from the workspace root |
| --- | --- |
| Customer unit tests | `pnpm --filter @santashop/app test` |
| Admin unit tests | `pnpm --filter @santashop/admin test` |
| Shared core tests | `pnpm --filter @santashop/core test` |
| Storybook type checks, lint, build, interactions, and accessibility | `pnpm run ci:storybook` |
| Desktop and mobile comparisons after a fresh Storybook build | `pnpm run storybook:visual` |
| Models compilation | `pnpm --filter @santashop/models build` |
| Functions unit tests | `pnpm run functions:test:unit` |
| Functions coverage and thresholds | `pnpm --filter @santashop/functions test:coverage` |
| Functions integration | `pnpm run functions:test:integration` |
| Tooling and email template checks | `node --test scripts/*.test.mjs scripts/load/*.test.mjs` |
| Browser test typecheck | `pnpm --filter @santashop/e2e typecheck` |
| Customer browser tests | `pnpm run e2e:test:app` |
| Admin browser tests | `pnpm run e2e:test:admin` |

For a focused iteration, run `pnpm exec ng test santashop-app --include="**/appointment-availability.spec.ts" --coverage=false --watch=false`.
Then run the complete affected package with coverage enabled.

## Compare coverage

Run the same full suite on the base revision and the proposed revision with the
same dependencies, generated settings, clocks, and coverage scope. Compare both
covered and total counts for statements, branches, functions, and lines per
package. Investigate lost paths even when the package clears its minimum.
When reducing test code, include shared helpers, stories, and newly added files
in the line count. Keep coverage exclusions and visual tolerances intact.

Angular coverage is enabled in [angular.json](../angular.json). The
[Angular thresholds](../vitest.config.mjs) include 80% lines. The
[Functions thresholds](../santashop-functions/vitest.config.ts) require 80%
for both lines and functions. Ordinary Functions unit runs skip coverage.
Report test results, threshold failures, and visual comparisons separately.

## Integration and environment limits

The normal Functions integration command includes the Registration Review,
nightly review, review actions, and denylist suites. Their fixtures use a separate
demo project within the shared local emulators, with cleanup between tests; no
extra opt-in test flags or dedicated ports are required.

The browser CI workflow typechecks the Playwright suite before downloading its
browser or starting emulators. The E2E TypeScript library includes ES2023 APIs
available in its Node 24 runtime. Its models type imports resolve directly to
shared source so the check also works before library builds on a fresh checkout.

Playwright E2E tests use the Firebase emulators and disposable seeded data. They cover
account access, registration, QR state, staff workflows, reports, refresh and
error recovery, owner operations, and concurrent requests. Customer and admin
servers share port 4100 and run sequentially on one machine. CI runs the two
targets on separate runners with separate emulator instances. Playwright runs
mobile Chromium and a bounded desktop Chromium smoke project.
Other browser engines require separate execution evidence.

External SES delivery, deployed rules, production load, backup restoration,
manual accessibility review, and operational monitoring require their own
checks. Passing local tests does not establish those outcomes. The
[integrated acceptance matrix](testing/integrated-test-suite.md) distinguishes
implemented scenarios from requirements without automated coverage.
