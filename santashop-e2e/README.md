# SantaShop E2E Tests

Use Playwright for customer and staff journeys that cross routes, permissions or persisted data. Use [Storybook](../docs/storybook.md) for isolated UI and [property tests](../docs/test-coverage.md) for TypeScript rules.

The [E2E guide](../docs/testing/e2e.md) owns setup, commands, configuration, and fixture APIs:

- [Runtime, setup, and alternate emulator ports](../docs/testing/e2e.md#runtime-and-configuration)
- [Automated suites and CI orchestration](../docs/testing/e2e.md#automated-suites)
- [Manual sessions and individual specs](../docs/testing/e2e.md#manual-debugging-and-individual-specs)
- [Interactive debugging and code generation](../docs/testing/e2e.md#interactive-debugging)
- [Reports and evidence](../docs/testing/e2e.md#reports-and-evidence)
- [Writing tests and using fixtures](../docs/testing/e2e.md#fixtures-and-supported-user-flows)
- [Browser scope and reliable assertions](../docs/testing/e2e.md#reliable-browser-assertions)

Read the [browser QA guide](../docs/browser-flow-testing.md) for deployed/manual
QA and data safety. The [integrated suite](../docs/testing/integrated-test-suite.md)
retains acceptance requirements and obligations that are not automated.

E2E helpers delete emulator fixtures. Verify the emulator target before using
them; never point this suite at a deployed site. Customer and admin suites share
emulator state on one machine and must run sequentially there. CI runs the
customer and admin targets on separate runners with separate emulator instances.

See [emulator helper contracts](../santashop-functions/src/fn/README.md) for seed inputs and cleanup limits.

## Package structure

- [tests/](tests/) — customer and staff feature specs
- [fixtures/](fixtures/) — custom fixtures and test utilities
- [playwright.config.ts](playwright.config.ts) — browser and reporting configuration
