# E2E fixture helpers

Use these callables only in [verified disposable emulators](../../../docs/testing/e2e.md#runtime-and-configuration). Never deploy or invoke them against production. Check the [exports](../index.ts) for the complete list and [helper implementation](testHelpers.ts) for input validation.

## Common callables

### `testSeedScenario(scenario: string)`

Seeds the database with predefined test scenarios.

Available scenarios:

- `create-account-enabled` - Registration and create account enabled
- `create-account-disabled` - Registration enabled, create account disabled
- `registration-closed` - Registration disabled
- `maintenance-mode` - Maintenance mode enabled
- `weather-mode` - Weather mode enabled
- `default` - Everything enabled (default state)

### `testSeedPublicParameters(params: object)`

Seeds `_testConfig/publicParameters` in verified emulators. It merges complete
nested defaults and validates the `PublicParameters` schema. Fields include:

- `registrationEnabled: boolean`
- `maintenanceModeEnabled: boolean`
- `weatherModeEnabled: boolean`
- `createAccountEnabled: boolean`
- `messageEn: string`
- `messageEs: string`
- `admin`: staff operating controls
- `globalAlert`: bilingual alert content and display control

### `testClearAllData()`

Clears configured test data in verified emulators. This includes:

- Documents in the explicitly listed Firestore collections, including `_testConfig`
- Auth users returned by the cleanup helper
- Storage objects under `registrations/` and `emailTemplates/`

This is not a general recursive or bucket-wide cleanup tool. The exact collection
list is in `clearAllData` in `testHelpers.ts`. Use isolated fixtures and verify
cleanup results when a test creates nested data.

### `testSeedAdminUser({ emailAddress, password, uid?, roles?, owner? })`

Creates an Auth emulator user and applies custom claims. This is intended for
admin-app end-to-end sign-in flows.

- `emailAddress: string`
- `password: string`
- `uid?: string`
- `roles?: ('admin' | 'checkin')[]` (defaults to both roles)
- `owner?: boolean` (separate owner capability)

### `testSeedDateTimeSlots({ slots })`

Seeds `dateTimeSlots` documents for schedule-editor tests.

Each slot supports:

- `id?: string`
- `programYear: number`
- `dateTime: string` (ISO string)
- `maxSlots: number`
- `slotsReserved?: number`
- `enabled?: boolean`
- `lastUpdated?: string` (ISO string)

## Arrange a journey

Use the [Playwright fixtures](../../../santashop-e2e/fixtures/test-fixtures.ts) from the [E2E guide](../../../docs/testing/e2e.md#fixtures-and-supported-user-flows).

1. Verify every endpoint and the cleanup scope before using `clearData()`.
2. Seed only the required state. For example, use `await seedScenario('create-account-enabled')` to make account creation available.
3. Complete the action through the application and assert the user-visible outcome. A successful seed proves only that setup completed.

The exports use `emulatorOnly`. Keep this boundary intact. These helpers lack App Check enforcement.
