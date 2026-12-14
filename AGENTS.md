# AGENTS.md

## Scope

This repository is a `pnpm` monorepo for Santa's Workshop applications and Firebase backends. Prefer workspace-root commands unless a package README says otherwise.

## Language and tooling

- Keep repository code, scripts, and configuration in TypeScript/JavaScript and Node.js tooling. Do not introduce a second language runtime or package manager.

## Annual reset and appointment capacity

- Each year, all customer data is cleared and the customer workflow starts over. Statistics and settings are retained. This describes the annual process; it does not authorize an agent to delete data.
- Overbooking is acceptable. Reducing customer friction takes priority over enforcing a hard appointment-capacity limit. Do not treat overbooking alone as a defect.
- A scheduled process updates date/time slot availability. During high demand, its schedule is manually changed to run more often; this is not automatic demand-based scaling.

## Monorepo map

| Path | Role | Notes |
| ---------------------- | --------------------------------- | ---------------------------------------------- |
| `santashop-app/` | Customer-facing Ionic/Angular app | Standalone Angular app with Firebase + Ionic |
| `santashop-admin/` | Admin Ionic/Angular app | Similar stack, separate routes and deploy flow |
| `santashop-core/` | Shared Angular library | Shared services, helpers, tokens, pipes |
| `santashop-models/` | Shared model library | Cross-project TypeScript data models |
| `santashop-functions/` | Firebase Cloud Functions | Webpack-built Node functions |
| `santashop-e2e/` | Playwright tests | End-to-end coverage for the app flow |
| `test-helpers/` | Shared unit-test helpers | Reuse mocks/providers before creating new ones |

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

## Angular and Ionic conventions

- This repo uses standalone Angular bootstrap and routing, not `NgModule`-based app setup. Follow the patterns in [`santashop-app/src/main.ts`](santashop-app/src/main.ts) and [`santashop-app/src/app/app.routes.ts`](santashop-app/src/app/app.routes.ts).
- Prefer consistency with nearby code over introducing a new architecture. The apps are heavily RxJS/observable-first even on modern Angular versions.
- Use lazy `loadComponent()` routes and existing guard patterns where applicable.
- Import standalone Ionic UI APIs from `@ionic/angular/standalone`; reserve `@ionic/angular` for non-standalone APIs that are not exported from the standalone entry point.
- Shared Angular exports live in [`santashop-core/src/index.ts`](santashop-core/src/index.ts) and shared models in [`santashop-models/src/index.ts`](santashop-models/src/index.ts). Check those public APIs before adding new cross-project utilities.

## Testing and validation

- Use the [Angular/Ionic frontend skill](.agents/skills/angular-ionic-frontend/SKILL.md) and [testing guide](docs/test-coverage.md) to choose coverage. Prefer fast-check properties for TypeScript contracts. Unit tests must never access UI elements. Put isolated rendering, focus, keyboard, and interaction checks in Storybook play functions.
- Preserve Playwright E2E journeys across routing, identity, permissions, and persistence. When consolidating tests, retain each distinct regression and compare all four coverage metrics for each affected package.

- Read [`docs/browser-flow-testing.md`](docs/browser-flow-testing.md) before browser testing against emulators, deployed test, or production. It defines account setup, role checks, journey coverage, and evidence requirements.
- Test data may be deleted in verified emulators or the deployed test project. Never run test cleanup against production.
- Never alter or delete preexisting production data without an explicit instruction identifying the intended change. During November and December (America/Denver), never alter or delete preexisting production data, even for an otherwise authorized test.
- Production browser testing is read-only by default. New production QA records and permissions require explicit approval. Do not delete production data as test cleanup, including newly created QA records.
- Unit tests use Angular's native Vitest runner in headless Chromium with coverage enabled and watch disabled in [`angular.json`](angular.json). Run `pnpm run test:browser:setup` once when Chromium is not installed.
- Typical scoped commands:
    - `pnpm --filter @santashop/app lint`
    - `pnpm --filter @santashop/app test`
    - `pnpm --filter @santashop/admin lint`
    - `pnpm --filter @santashop/admin test`
    - `pnpm --filter @santashop/core test`
- Reuse helpers from [`test-helpers/`](test-helpers/) before introducing new mocks or test utilities.
- End-to-end orchestration lives in the root [`package.json`](package.json) and package docs at [`santashop-e2e/README.md`](santashop-e2e/README.md). Note that both app and admin `start:test` scripts use port `4100`, so only run one test server at a time.

## Firebase and functions gotchas

- Before changing app callable clients, Functions, shared helpers/models, Firestore writes/triggers, task dispatch, routing, or schedules, read [the function call map](docs/function-call-map.md).
- Trace runtime cycles through local helper calls, HTTP/callable calls, Cloud Tasks, and Firestore writes. Match create/update/delete/write events to the actual trigger. A `set` with merge can create a missing document. A retry limit on one task does not bound a chain of newly queued tasks. Imports and Firestore reads alone are not runtime call edges.
- Preserve focused runtime regression tests when changing these paths. The email handler must only update existing queue records. Keep the worker backup deadline separate from purge resumption, and release locks only when the operation ID matches. Review continuations and their stop conditions explicitly; no source-hash or generated call-graph gate certifies that a workflow is cycle-free.

- Emulator-oriented scripts target the `santas-workshop-test` Firebase project; start with the root [`README.md`](README.md) for setup.
- `santashop-functions` uses webpack and declares Node `24`, matching the root workspace Node `24` floor for app/tooling workflows. Check the relevant package before changing runtime-sensitive code.
- In the Functions shell, callable functions must be invoked with a `data` wrapper such as `myFunction({ data: { ... } })`. See [`santashop-functions/FUNCTIONS_SHELL_GUIDE.md`](santashop-functions/FUNCTIONS_SHELL_GUIDE.md).
- If a new callable function or rewrite behaves like a hosting redirect locally, verify the relevant entries in [`firebase.json`](firebase.json).

## Good reference files

- [`README.md`](README.md) — workspace overview, prerequisites, and root workflows
- [`package.json`](package.json) — root scripts for builds, emulators, deployment, and e2e
- [`angular.json`](angular.json) — project names, build/test targets, and configurations
- [`pnpm-workspace.yaml`](pnpm-workspace.yaml) — workspace packages and dependency catalogs
- [`santashop-app/README.md`](santashop-app/README.md) and [`santashop-core/README.md`](santashop-core/README.md) — package-specific notes
- [`santashop-e2e/README.md`](santashop-e2e/README.md) — Playwright workflow and report usage
- [`santashop-functions/FUNCTIONS_SHELL_GUIDE.md`](santashop-functions/FUNCTIONS_SHELL_GUIDE.md) — callable/scheduled function testing patterns
