# Santa's Workshop

Santa's Workshop supports seasonal family registration, appointment booking and staff check-in. Both Angular apps share [Lit controls](santashop-core/README.md), TypeScript models, Angular services and a Firebase backend.

[Project documentation](docs/README.md) · [Contributor instructions](AGENTS.md) · [Testing](docs/test-coverage.md) · [Release procedure](docs/release-readiness.md)

## Local development

1. Use Node.js 24.15 or later in the 24 series and pnpm 10.34.9 or later in the 10 series. For reproducible builds, match [.nvmrc](.nvmrc), [.npmrc](.npmrc) and the [workspace manifest](package.json).
2. Run `pnpm install` at the repository root.
3. Copy `.env.example` to `.env` and follow [local configuration](docs/SECRETS_AND_CONFIGURATION.md#local-development). Keep real keys out of Git.
4. Read the [browser procedure](docs/browser-flow-testing.md) before using emulators. Start **one** app with its emulators. Check that the emulator ports are ready and that the intended app opens.

| Task | Root command | Details |
| --- | --- | --- |
| Register a customer | `pnpm run dev:app:local` | [Customer app](santashop-app/README.md) |
| Work on staff workflows | `pnpm run dev:admin:local` | [Admin app](santashop-admin/README.md) |
| Develop isolated UI with fixtures | `pnpm run storybook` | [Storybook](docs/storybook.md) |
| Start local emulators separately | `pnpm run emulators:start:local` | [Functions](santashop-functions/README.md) |

Local development uses `demo-santashop` with Firestore on port 8080. [E2E](docs/testing/e2e.md#runtime-and-configuration) uses the same project ID on port 8180. The separate `pnpm run emulators:start` workflow selects `santas-workshop-test` and imports and exports `.firebase`. Verify the project and endpoints before seeding or clearing fixtures.

## Shared dependencies and builds

Edit versions in [the workspace catalogs](pnpm-workspace.yaml). Use `catalog:` in consumer manifests and `catalog:functions` for the Functions catalog. Run `pnpm install` after changes.

Build [models](santashop-models/src/index.ts) before [core](santashop-core/README.md). Root application builds prepare both libraries. **Production builds** (`pnpm run app:build` or `pnpm run admin:build`) load production configuration and defaults. Use the local commands above for emulator work.

The generator writes each app's `src/config.ts` and `src/firebase.config.ts`. Development and TEST can share the Angular development profile. Verify the generated Firebase target before acting. See [configuration and credential handling](docs/SECRETS_AND_CONFIGURATION.md) for environment variables and [secret synchronization](docs/SECRETS_AND_CONFIGURATION.md#synchronize-repository-secrets).

Read the [runtime call map](docs/function-call-map.md) before changing callable clients, shared helpers or models, routing, Functions, queue writes, triggers or schedules.

## Testing

Start with the [testing guide](docs/test-coverage.md) for layer selection, examples, and coverage checks. Use property tests for TypeScript rules, [Storybook](docs/storybook.md) for isolated UI behavior, and [Playwright with Firebase emulators](docs/testing/e2e.md) for complete journeys. The [frontend skill](.agents/skills/angular-ionic-frontend/SKILL.md) indexes the stack-specific workflows.

### Verify the waiting list and yearly reset

Use [PDD Kit 0.0.13](https://github.com/githubnext/pdd-kit) and Node.js 24.22.3
in a Linux checkout. In WSL, keep the checkout on the Linux filesystem. The
[Functions workflow](.github/workflows/functions-pr-validation.yml) pins the installer.

```bash
pdd-kit tool lemmascript install
pdd-kit tool tla install
eval "$(pdd-kit tool env)"
pnpm run functions:test:proof
```

Edit the TypeScript contracts and the corresponding `.proof.lean` files. Include
regenerated `.types.lean` and `.def.lean` files with the changes. The command
checks the [eligibility](santashop-models/src/lib/waiting-list-policy.ts) and
[delivery](santashop-functions/src/fn/waitingListDelivery.ts) rules in Lean.
It also checks the [reset model](santashop-functions/src/fn/YearlyReset.model/MCYearlyReset.cfg)
with TLC. Update the model when changing the worker protocol. Run the Functions
tests to check the implementation, including the Firestore transactions.

### Run E2E Tests

Follow the [browser testing procedure](docs/browser-flow-testing.md) and [emulator setup](docs/testing/e2e.md#runtime-and-configuration) first. The command starts its own disposable emulators and clears fixtures. Stop any overlapping local emulator session you own before running it.

```bash
pnpm run e2e:test
```

## Deployment

Check [CI target selection](docs/ci-selection.md) for the jobs a change requires. Follow [release readiness](docs/release-readiness.md#exact-sha-release-evidence-and-owner-approval) for TEST deployment, test skips, production approval of the same revision and rollback. Record results under the [archive policy](docs/README.md#recording-future-work).

Functions deploy only through GitHub Actions. See the [deployment workflow](docs/SECRETS_AND_CONFIGURATION.md#github-actions-deployment-flow) for credentials and packaging.
