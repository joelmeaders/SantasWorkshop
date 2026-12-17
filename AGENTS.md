# AGENTS.md

Use this file for workspace rules. Follow the [documentation index](docs/README.md) for detailed procedures. Work from the repository root unless a package guide directs otherwise.

## Choose the task

| When changing | Read first |
| --- | --- |
| Workspace setup, dependencies or builds | [Root README](README.md) and [scripts](package.json) |
| Customer or staff workflows | [Customer](docs/app/ARCHITECTURE_OVERVIEW.md) or [admin architecture](docs/admin/ARCHITECTURE_OVERVIEW.md) and [frontend skill](.agents/skills/angular-ionic-frontend/SKILL.md) |
| Shared contracts, callable clients or backend behavior | [Runtime call map](docs/function-call-map.md) and [Functions reference](docs/functions-reference.md) |
| Tests or fixtures | [Test selection](docs/test-coverage.md) and [browser safety](docs/browser-flow-testing.md) |
| Configuration, validation or release | [Configuration](docs/SECRETS_AND_CONFIGURATION.md), [CI selection](docs/ci-selection.md) and [release gates](docs/release-readiness.md) |

Use TypeScript/JavaScript, Node.js and pnpm for code, scripts and configuration. Do not introduce another runtime or package manager.

## Annual reset and appointment capacity

- Each year, all customer data is cleared and the customer workflow starts over. Statistics and settings are retained. This describes the annual process; it does not authorize an agent to delete data.
- Overbooking is acceptable. Reducing customer friction takes priority over enforcing a hard appointment-capacity limit. Do not treat overbooking alone as a defect.
- A scheduled process updates date/time slot availability. During high demand, its schedule is manually changed to run more often; this is not automatic demand-based scaling.

## Working rules

- Create dated reports, release evidence, agent logs/handoffs, audit results, PR drafts, meeting notes, and one-time migration records directly in `C:\Users\joelm\OneDrive\Documents\Notes\Joel's Obsidian Vault\Denver Santas Claus Shop\Archive`, under the relevant topic. Do not create these records in the repository, including ignored folders, or append run results to maintained procedures. Follow [the documentation policy](docs/README.md#recording-future-work) for naming, evidence, generated artifacts, and unavailable-vault handling.
- Keep maintained code/project guidance and changelogs in Git. Preserve historical source records in the vault before extracting reusable guidance. A report remains transient even if its filename has no date.

- Continue authorized work through validation and PR preparation without asking for the same approval again. User instruction (October 7, 2026): every merge requires the user's explicit approval; do not merge automatically or enable automatic merging. This supersedes the September 7 merge authorization. Do not impersonate a reviewer or change branch protection. Report actual checks and any bypassed gate.
- The user has approved acceptance of the application's terms for labeled QA signup accounts in the deployed test project. This does not authorize unrelated agreements or override a browser tool's required user handoff.
- This standing authorization does not waive the production data and seasonal restrictions below or authorize unrelated destructive actions.

- Every PR must advance the workspace version in root `package.json` and add a matching dated entry to root `CHANGELOG.md`, including documentation-only PRs. Also advance the version and update the changelog for each affected application or versioned package. Follow the current release series (for example, `2026.09.0-beta.9` to `2026.09.0-beta.10`); use a larger version increment when the change requires it. Keep the version and changelog entries together in the PR, describing its final scope. Further commits to the same PR do not require another increment. Do not change unrelated application versions or fixed Storybook release fixtures solely to match the workspace version. Verify these updates before requesting merge approval.

- Install dependencies with `pnpm install`.
- Dependency versions are centralized in [`pnpm-workspace.yaml`](pnpm-workspace.yaml) via `catalog:` references. When changing package versions, update the catalog instead of leaf `package.json` files.
- `santashop-app` and `santashop-admin` depend on fresh builds of `@santashop/models` and `@santashop/core`. Use the root build scripts in [`package.json`](package.json) or run the package `prebuild` script before app/admin builds.
- Keep validation scoped to the package you changed. Prefer targeted lint/test/build runs over full-workspace or e2e runs unless the task truly crosses package boundaries.
- Root ESLint is strict: explicit return types and member accessibility are expected, unused vars are errors, and Angular component classes must end in `Page` or `Component`. See [`eslint.config.js`](eslint.config.js).

## Angular and Lit conventions

- This repo uses standalone Angular bootstrap and routing, not `NgModule`-based app setup. Follow the patterns in [`santashop-app/src/main.ts`](santashop-app/src/main.ts) and [`santashop-app/src/app/app.routes.ts`](santashop-app/src/app/app.routes.ts).
- Keep Angular pages and components focused on rendering, input, focus and other view interactions. Put workflow decisions and data access in scoped services or composables. Expose state as signals and derive values with `computed`.
- Keep RxJS at boundaries that need ordered events, cancellation, timing or shared listeners. Bind each subscription or resource to the lifetime of its consumer.
- Use lazy `loadComponent()` routes and existing guard patterns where applicable.
- Prefer native HTML controls. Import the shared Lit controls and Angular directives from `@santashop/core/ui`. Register them through `provideCustomerUI()` or `provideAdminUI()` at bootstrap. Import staff-only selectors and swipe actions from `@santashop/core/ui/staff` and register `provideStaffControls()` on the authenticated admin route.
- Shared Angular exports live in [`santashop-core/src/index.ts`](santashop-core/src/index.ts) and shared models in [`santashop-models/src/index.ts`](santashop-models/src/index.ts). Check those public APIs before adding new cross-project utilities.

## Testing and validation

- Use the [Angular/Lit frontend skill](.agents/skills/angular-ionic-frontend/SKILL.md) and [testing guide](docs/test-coverage.md) to choose coverage. Prefer fast-check properties for TypeScript contracts. Unit tests must never access UI elements. Put isolated rendering, focus, keyboard, and interaction checks in Storybook play functions.
- Preserve Playwright E2E journeys across routing, identity, permissions, and persistence. When consolidating tests, retain each distinct regression and compare all four coverage metrics for each affected package.

- Read [`docs/browser-flow-testing.md`](docs/browser-flow-testing.md) before browser testing against emulators, deployed test, or production. It defines account setup, role checks, journey coverage, and evidence requirements.
- Test data may be deleted in verified emulators or the deployed test project. Never run test cleanup against production.
- Never alter or delete preexisting production data without an explicit instruction identifying the intended change. During November and December (America/Denver), never alter or delete preexisting production data, even for an otherwise authorized test.
- Production browser testing is read-only by default. New production QA records and permissions require explicit approval. Do not delete production data as test cleanup, including newly created QA records.
- Unit tests use Angular's native Vitest runner in headless Chromium with coverage enabled and watch disabled in [`angular.json`](angular.json). Run `pnpm run test:browser:setup` once when Chromium is not installed.
- Choose [scoped checks](docs/test-coverage.md#run-checks) from the affected package. Reuse helpers from [`test-helpers/`](test-helpers/) before introducing new mocks or test utilities.
- End-to-end orchestration lives in the root [`package.json`](package.json) and package docs at [`santashop-e2e/README.md`](santashop-e2e/README.md). Note that both app and admin `start:test` scripts use port `4100`, so only run one test server at a time.

## Firebase and Functions safeguards

- Before changing app callable clients, Functions, shared helpers/models, Firestore writes/triggers, task dispatch, routing, or schedules, read [the function call map](docs/function-call-map.md).
- Trace runtime cycles through local helper calls, HTTP/callable calls, Cloud Tasks, and Firestore writes. Match create/update/delete/write events to the actual trigger. A `set` with merge can create a missing document. A retry limit on one task does not bound a chain of newly queued tasks. Imports and Firestore reads alone are not runtime call edges.
- Preserve focused runtime regression tests when changing these paths. The email handler must only update existing queue records. Keep the worker backup deadline separate from purge resumption, and release locks only when the operation ID matches. Review continuations and their stop conditions explicitly; no source-hash or generated call-graph gate certifies that a workflow is cycle-free.

- Verify the [emulator target](docs/testing/e2e.md#runtime-and-configuration). Local and E2E runners use `demo-santashop` with different Firestore ports. The separate `emulators:start` command selects `santas-workshop-test`.
- `santashop-functions` uses webpack and declares Node `24`, matching the root workspace Node `24` floor for app/tooling workflows. Check the relevant package before changing runtime-sensitive code.
- In the Functions shell, callable functions must be invoked with a `data` wrapper such as `myFunction({ data: { ... } })`. See [`santashop-functions/FUNCTIONS_SHELL_GUIDE.md`](santashop-functions/FUNCTIONS_SHELL_GUIDE.md).
- If a new callable function or rewrite behaves like a hosting redirect locally, verify the relevant entries in [`firebase.json`](firebase.json).
