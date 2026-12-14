---
name: angular-ionic-frontend
description: Build, refactor, test, and debug standalone Angular and Ionic frontends using TypeScript, signals, RxJS, and Firebase. Use for component and page work, forms, routing, data access, Vitest and fast-check properties, Storybook interactions and visuals, or Playwright journeys with Firebase emulators.
---

# Angular and Ionic frontend

## Table of contents

Open the reference for the contract you are changing. For example, a form can have a validation rule, a visible error and a saved record. Follow each relevant row once.

| Task | Reference |
| --- | --- |
| Build a page, form, route, or service | [Frontend implementation](references/frontend.md) |
| Test a TypeScript rule, stream, or state transition | [Vitest and fast-check](references/logic.md) |
| Verify rendered UI, accessibility, or visual changes | [Storybook](references/storybook.md) |
| Test a journey, troubleshoot authentication, or diagnose emulator failures | [Playwright and Firebase](references/journeys.md) |

## Start with the contract

Read the workspace instructions and the nearest working example. Resolve commands from package scripts, runtime versions from the manifest, and targets from the checked-in configuration. Use the project's TypeScript and Node tooling.

Describe the observable outcome and the failure the change must prevent. Prefer properties for variable TypeScript rules. Keep UI element access in Storybook or integrated browser tests. Preserve E2E coverage for real journeys. A passing isolated check cannot establish a working integration.

Run the narrow check first, then the affected suites. Report the environment, checks performed, and any remaining failures. Keep generated configuration, credentials, and test artifacts out of commits.
