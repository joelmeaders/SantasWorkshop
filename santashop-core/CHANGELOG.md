# Changelog - @santashop/core

All notable changes to the core library will be documented in this file.

## [2026.12.5] - 2026-12-19

### Changed

- Read and write through Firestore Lite. Each subscription fetches once, including appointment queries.

## [2026.12.4] - 2026-12-16

### Changed

- Expose current settings, user identity and staff permissions as signals while preserving ordered authentication events for route and session changes.
- Share child editing, password reset, appointment and date handling between both apps. Initialize password sign-in with the existing persistence options.
- Expose staff selectors and swipe actions through `@santashop/core/ui/staff` so the sign-in screen can load the common controls separately.

## [2026.12.3] - 2026-12-16

### Changed

- Provide reactive fields, staged selections, swipe actions, dialogs and notifications through the shared Lit UI entry point. Register only the controls each app uses and dismiss session dialogs on account changes.
- Share one Firestore test double across repository and calendar tests so the child editor can load reliably.

## [2026.12.2] - 2026-12-14

### Changed

- Share Firebase startup, Firestore access, configuration refresh, language preferences, and application updates.
- Provide common Ionic styles, keyboard scrolling for labelled regions, and one referral directory for both apps.

## [2026.12.1] - 2026-12-13

### Changed

- Exercise sign-in limits, identity changes, and staff role combinations with property-based tests.
- Check reauthentication, update notifications, form validation, and calendar conversions over generated input ranges.
- Exercise the Firestore repository and its wrapper together, including document IDs, converters, and listener cleanup.
- Test update messages and validation errors directly and isolate service lifecycle events from the browser document.

## [2026.12.0] - 2026-12-10

### Changed

- Check for application updates every five minutes without interrupting the current page.

## [2026.11.16] - 2026-11-18

### Changed

- Update shared Angular and Firebase peer dependencies, TypeScript helpers, and library build tooling within their current major versions.

## [2026.11.15] - 2026-11-17

### Changed

- Verify Firebase Auth and Firestore listener cleanup after a value, an error, or explicit subscription cancellation.

## [2026.11.14] - 2026-11-14

### Fixed

- Expose operational notices from one public configuration snapshot after initial settings loading settles.

## [2026.10.26] - 2026-10-26

### Changed

- Release the confirmed 2026 event details: 1812 35th Street, Denver, CO 80216, parking off Brighton Blvd., and December 11, 12, 14, and 15.
- Advance the affected packages to stable version `2026.10.26`.

## [2026.09.0-beta.12] - 2026-10-23

### Fixed

- Publish non-secret email recovery context only after verifying the original UID, and clear it on a new attempt or identity change (#227).
- Resume interrupted signup from a saved non-secret intent, preserve one identity and owned QR object, and recover setup through normal customer sign-in (#207).

- Recover sign-in when an Admin email change invalidates the Firebase session. Verify the original UID and retain the original failure and email-change operation for retry (#227).

- Refresh the authenticated token before requesting an email change (#225).

## [2026.09.0-beta.3] - Unreleased

### Added

- Shared Remote Config public-settings source with validated defaults, lifecycle recovery, retry backoff, and configuration status.
- Shared application update service and user prompts.

### Changed

- Remove Firestore public-settings sources while preserving the source interface and AppStateService observables.

## [2026.09.0-alpha.1] - Unreleased

### Added

- Add separate shared admin entry points and public-parameter sources for deferred Firebase loading.

### Changed

- Use roles and the distinct owner capability in shared authorization.
- Document supported one-shot and realtime repository contracts.
- Upgraded peer dependencies to Angular 22.1 and migrated unit tests to native Vitest in headless Chromium.

### Removed

- Remove the profile-version token and unused referral-update callable wrapper.

## [2025.0.1] - 2025-11-09

### Fixed

- Test suite compatibility: No changes required for this package

## [2025.0.0] - 2025-11-09

### Added

- **App State Service**: New centralized app state management service
- Enhanced contextual data helpers
- Improved type definitions across services

### Changed

- **Breaking**: Migrated to ESLint flat config format
- **Breaking**: Updated peer dependencies to Angular 20 and Firebase 11
- **Auth Wrapper**: Improved authentication wrapper with better error handling
- **Firestore Wrapper**: Enhanced Firestore wrapper with improved type safety
- **Fire Repo Lite**: Refactored repository service with better performance
- **Auth Service**: Enhanced authentication service with improved state management
- **Error Handler**: Better error logging and reporting

### Removed

- **Breaking**: Removed deprecated `FireRepoBase` service
- Legacy `.eslintrc.json` configuration

### Fixed

- Type errors in service wrappers
- Import path inconsistencies
- Test suite compatibility issues
- Date/time helper edge cases

---

## Previous Versions

### [1.0.0] - Previous Release

- See git history for changes prior to 2025.0.0
