# Customer application

The Angular application uses native HTML and Lit controls. It provides customer account creation,
registration, appointment selection, and confirmation. See the
[architecture](../docs/app/ARCHITECTURE_OVERVIEW.md) and [workspace setup](../README.md#local-development).

Use [Storybook](../docs/storybook.md) for a single screen. For a full journey, read [browser safety](../docs/browser-flow-testing.md) first. Choose a command from the workspace root and stop the local server before running E2E.

```text
pnpm run dev:app:local
pnpm --filter @santashop/app lint
pnpm --filter @santashop/app test
pnpm run e2e:test:app
```

Local development uses Firebase emulators. The root scripts generate
configuration and build the shared libraries. Both E2E application servers use
port 4100, so run customer and admin suites sequentially.
