# Firebase Functions

This package uses Firebase Functions v2 callable, Firestore, scheduler, and task
handlers. Firebase configuration selects `nodejs24`; local tooling requires
Node.js 24.15 or later. Use the workspace pnpm commands.

Start with the [handler inventory](../docs/functions-reference.md). Before changing a runtime path, trace the [call boundaries](../docs/function-call-map.md) and identify any new writes or continuations.

## Configuration

Copy the root `.env.example` to the ignored root `.env` and set explicit
`LOCAL_`, `TEST_`, or `PROD_` inputs for the selected target. The root generator
writes a project-specific dotenv file; Firebase supplies its unprefixed values
through `process.env`. See [configuration](../docs/SECRETS_AND_CONFIGURATION.md).
Functions deployment runs through GitHub Actions and its predeploy guard.

## Validation

Choose [focused tests](../docs/test-coverage.md) for the affected contract, then verify emulator behavior. Preserve the [email queue](../docs/function-call-map.md#email-queue-never-recreate-a-triggering-document) and [owner worker](../docs/function-call-map.md#owner-worker-bounded-backup-continuation-resumable-purge) regression cases. Run commands from the workspace root.

```text
pnpm --filter @santashop/functions lint
pnpm --filter @santashop/functions test:unit
pnpm --filter @santashop/functions build
pnpm run functions:test:integration
```

Integration tests invoke handlers with real Auth, Firestore, and Storage
emulators. Emulator email sending is disabled by default. Published template
keys and explicit mappings are required for template sends.

For manual emulator calls, see [Functions shell](FUNCTIONS_SHELL_GUIDE.md).
Callable requests use a `data` wrapper. Keep Hosting rewrites in `firebase.json`
aligned with exported callable endpoints.
