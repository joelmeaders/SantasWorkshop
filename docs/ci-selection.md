# CI target selection

Inspect the [selection job](../.github/workflows/ci-changes.yml) and [selection rules](../scripts/ci-changes.mjs) when an unexpected job runs or a target is missing.
Each workflow starts a selection job. Unselected test and deployment jobs are
skipped. The selection job reports the changed files and selected work in its
GitHub Actions summary.

## Predict affected targets

PR selection compares the head with its merge base. Push selection compares the
previous and current commit. Renames select both the old and new consumers.
A failed Git comparison fails selection and blocks deployment.

| Change                                           | PR validation                                                                      | Automatic TEST deployment            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------ |
| Customer app source or assets                    | App unit/build, app E2E, app Storybook                                             | App Hosting                          |
| Admin source or assets                           | Admin unit/build, admin E2E, admin Storybook                                       | Admin Hosting                        |
| App or admin unit test                           | That application's unit/build job                                                  | None                                 |
| App or admin E2E test                            | That application's E2E suite                                                       | None                                 |
| App or admin story or snapshot                   | That application's Storybook checks                                                | None                                 |
| Shared browser fixture or emulator configuration | Both E2E suites                                                                    | None                                 |
| Shared Angular core runtime                      | Core tests, both UI jobs, both E2E suites, both Storybook targets                  | Both Hosting targets                 |
| Shared models runtime                            | Core tests, both UI jobs, Functions tests, both E2E suites, both Storybook targets | Both Hosting targets and Functions   |
| Functions runtime or build input                 | Functions tests and proofs, both consuming E2E suites                              | Functions                            |
| Functions test, Lean proof or reset model input   | Functions tests and proofs                                                         | None                                 |
| Firebase rules or indexes                        | Functions integration coverage and both E2E suites                                 | Rules and indexes, without Functions |
| CI selection or release policy                   | Workflow and release contract tests                                                | None                                 |
| Root tooling test                                | All root tooling and load regression tests                                         | None                                 |
| Admin email template asset                       | Admin checks and email template content tests                                      | Admin Hosting                        |
| Maintained README, changelog, or documentation   | Selection and final status only                                                    | None                                 |

A backend change can affect both applications, so it validates both browser
journeys. It does not publish unchanged Hosting bundles. E2E jobs build local
Functions to run the emulators. That build is not a cloud deployment.

The Functions PR workflow runs the [formal checks](../README.md#verify-the-waiting-list-and-yearly-reset)
whenever Functions validation is selected, including shared models changes.
CI rejects generated Lean files that are missing from Git or differ after regeneration.

## Shared inputs and build preparation

Each UI job builds the shared models and core libraries once for its unit tests
and Hosting builds. Release jobs load their validated Remote Config defaults
before that preparation so the compiled models contain the selected project's
settings. The job then uses the `ci:app:build:*:prepared` or
`ci:admin:build:*:prepared` commands; ordinary build commands still prepare their
own libraries. Preparation is not shared across jobs or environments, and E2E
keeps its separate emulator preparation.

Shared JSON and YAML files receive content comparison. Root scripts select their
named consumer. Angular project changes select the changed project. Firebase
Hosting configuration selects its site. Lockfile changes follow each importer's
resolved dependency graph, including transitive dependencies and integrity data.
Named dependency catalogs select the packages that consume them. Root release
metadata does not trigger a deployment. App package versions do affect their
built configuration and therefore select that application.

Unknown shared executable inputs, unsupported dependency formats, and malformed
configuration select all consumers conservatively. Add an explicit rule and a
regression test when introducing a new input with narrower ownership.

Storybook uses `STORYBOOK_TARGETS=app` or `STORYBOOK_TARGETS=admin`. Each matrix job
runs the selected stories, lint, typecheck, behavior tests, and visual comparisons.
Existing snapshot names and paths stay the same. Local commands without this
variable include both applications.

## Release evidence

For manual releases, follow [the release procedure](release-readiness.md#manual-releases-and-rollback). Check the selected revision and the result of each required job. A skipped check provides no test evidence. Record any authorized emergency skip explicitly.

## Verify a selection change

Run the selection and workflow regression checks from the root. Several checks execute workflow snippets with Bash. On Windows, verify that Git Bash can start in the test environment.

```sh
node --test scripts/*.test.mjs scripts/load/*.test.mjs
```

The suite evaluates the real workflow job conditions with successful, failed,
cancelled, and deliberately skipped results. Deployment tests use injected local
command recorders and do not call Firebase.
