# Project documentation

Start with [workspace setup](../README.md) or [contributor instructions](../AGENTS.md). Follow the task below to the guide that owns the decision.

## Start here

### Define or change a feature

- Trace an outcome from [business policy](requirements/BUSINESS_REQUIREMENTS.md) through [functional behavior](requirements/FUNCTIONAL_REQUIREMENTS.md) and [quality constraints](requirements/NON_FUNCTIONAL_REQUIREMENTS.md) to [acceptance scenarios](testing/integrated-test-suite.md).
- Follow [customer routes](app/ARCHITECTURE_OVERVIEW.md) or [staff workflows](admin/ARCHITECTURE_OVERVIEW.md). Check [admin data freshness](admin/DATA_FRESHNESS.md) before changing reads.
- Check the [Functions inventory](functions-reference.md) for handlers and the [runtime call map](function-call-map.md) for side effects and stop conditions.
- Look up [waiting-list campaigns](waiting-list.md), [bilingual email templates](email-templates.md) or [analytics and reporting](analytics-and-reporting.md).

### Work in a package

[Customer](../santashop-app/README.md) · [Admin](../santashop-admin/README.md) · [Core](../santashop-core/README.md) · [Models](../santashop-models/src/index.ts) · [Functions](../santashop-functions/README.md) · [Playwright](../santashop-e2e/README.md)

### Verify a change

- [Choose a test and compare coverage](test-coverage.md). Use the [frontend skill](../.agents/skills/angular-ionic-frontend/SKILL.md) for stack-specific workflows.
- Exercise isolated UI in [Storybook](storybook.md). Read [browser safety](browser-flow-testing.md) before [emulator journeys](testing/e2e.md).
- Inspect [emulator fixtures](../santashop-functions/src/fn/README.md) or [invoke Functions locally](../santashop-functions/FUNCTIONS_SHELL_GUIDE.md).
- Check [CI target selection](ci-selection.md) to see which jobs a change affects.

### Configure and operate the service

- Set up [credentials and environments](SECRETS_AND_CONFIGURATION.md) or change [Remote Config](remote-config.md).
- Follow [release gates](release-readiness.md), [browser update behavior](service-worker-caching.md) and [yearly startup](yearly-startup.md).
- Review [hosted load acceptance](../scripts/load/acceptance.md) and [resource sizing](../scripts/load/resource-sizing.md) before using the [load harness](../scripts/load/README.md).

## Maintain a guide

State the task and target environment first. Put safety checks before commands. Link to the owning procedure for shared steps. Keep examples tied to observable outcomes and distinguish requirements from implemented behavior.

When behavior changes, update the guide with the code. Check relative links, heading anchors and commands against the current package scripts. Report what you verified and which environments remain untested.

## Where records belong

Release notes other than changelogs, dated test results, audits, agent handoffs,
PR drafts, deployment evidence, meeting notes, and one-time migration snapshots
belong in the Denver Santa Claus Shop project in the owner's Obsidian vault.
The existing vault folder is named **Denver Santas Claus Shop**. Open its
[project home](obsidian://open?vault=Joel%27s%20Obsidian%20Vault&file=Denver%20Santas%20Claus%20Shop%2FProject%20Home)
to find release, QA, load, configuration, and OneNote records.

Keep repository and package `CHANGELOG.md` files in Git. Also keep application
assets, fixtures, visual test baselines, generated source inventories, and
configuration that the application or tooling consumes. A year in an email
starter's asset path does not make it a release log.

When a page mixes a procedure with a result, preserve its dated version in the
vault and keep the maintained procedure here. Link to the procedure from other
repository pages. Historical references in changelogs may retain their original
paths; Git history and the vault's source-path inventory preserve those records.

## Recording future work

Create authored records directly under this existing project path:

```text
C:\Users\joelm\OneDrive\Documents\Notes\Joel's Obsidian Vault\Denver Santas Claus Shop\Archive
```

Use the topic folders `Releases`, `QA`, `Load and Resources`, `Remote Config`,
`Email`, or `Website`; add another topic when needed. Name a new note
`YYYY-MM-DD <subject>.md`, using the work's date in America/Denver. Include a
run ID or revision when needed to distinguish multiple records on the same day.
Add a link to the note in the vault's `Archive Index.md`.

For each dated record, include its source revision, environment, date, result,
limits, and relevant evidence. Keep actual deployment results separate from
source inspection, local tests, and emulator checks. Preserve original records
when adding a later correction; mark superseded instructions clearly.

Do not create authored reports in the repository, including ignored folders,
or disguise a point-in-time report with an undated name. Keep maintained
procedures free of run histories and completion logs. Changelogs remain in Git.

Tools may write generated artifacts such as Playwright output, screenshots,
load journals, and resource JSON to their existing ignored output folders.
Write the narrative report in the vault and link selected evidence. At handoff,
copy selected artifacts to `Sources` in the vault, record their original paths,
and verify their hashes before any authorized removal of local copies. Preserve
earlier evidence when recording a correction or later result.

If the vault is unavailable, keep working and disclose the missing archive step.
Use an OS temporary directory outside the repository if the report must be saved;
report its path and migrate it when the vault becomes available. Do not silently
fall back to repository documentation or claim the archive is complete.

Keep secrets and credentials out of notes. Do not copy dependency caches, generated build trees, or unrelated personal notes into
the project archive.
