# Changelog - @santashop/e2e

All notable changes to the E2E testing suite will be documented in this file.

## [2026.12.19] - 2026-12-19

### Changed

- Check that the camera preview stays off until staff opt in and stops after check-in.

## [2026.10.39] - 2026-12-19

### Changed

- Verify minute-based check-in and appointment updates, the shopper access check on return to the tab, and on-demand staff schedule reads. Allow time for the slot generation status check.

## [2026.10.38] - 2026-12-16

### Changed

- Exercise native fields, switches and dialogs in both apps. Verify cross-tab sign-out with dialogs open, staff role selection by keyboard, long-form scrolling and returning from a scan timeline.

## [2026.10.37] - 2026-12-14

### Changed

- Exercise keyboard and language changes across account access, child editing, check-in, search, and registration review.
- Check staff permission changes and schedule edits against persisted records and current controls.

## [2026.10.36] - 2026-12-13

### Changed

- Align the browser and booking clocks for the Denver appointment test and target enabled fields when resetting staff searches.

## [2026.10.35] - 2026-11-19

### Changed

- Exercise Registration Review and denylist access without feature flags.

## [2026.10.34] - 2026-11-18

### Changed

- Update Playwright and accessibility test dependencies within their current major versions.

## [2026.10.33] - 2026-11-17

### Changed

- Cover the explicit cancellation label, the removal of the Check-in Shopper Access section, and private ban storage.

## [2026.10.32] - 2026-11-17

### Changed

- Remove obsolete child-input and fresh-session sign-out waits and select appointments by their exact IDs.
- Assert persisted referrals, blocked incomplete registrations, invalid birth-date behavior, and completed staff-access denial.
- Add a suite typecheck command using the ES2023 declarations supported by Node 24.

## [2026.10.31] - 2026-11-17

### Changed

- Exercise record-scoped Registration Review controls and structured reasons.

## [2026.10.30] - 2026-11-16

### Added

- Exercise Registration Review permissions, search, notes, notifications, cancel/reinstate, and email block controls with local Firebase emulators.

## [2026.10.29] - 2026-11-16

### Fixed

- Verify that shopper access is read-only from registration review.

## [2026.10.28] - 2026-11-11

### Added

- Verify admin self-service password recovery with emulator reset completion, maintenance-mode access, and account-private unknown-email confirmation.

## [2026.10.27] - 2026-11-11

### Changed

- Match the clearer already-used ticket warning while preserving blocked-entry and risk-history assertions.

## [2026.10.26] - 2026-10-26

### Changed

- Release the confirmed 2026 event details: 1812 35th Street, Denver, CO 80216, parking off Brighton Blvd., and December 11, 12, 14, and 15.
- Advance the affected packages to stable version `2026.10.26`.

## [2026.09.0-beta.12] - 2026-10-23

### Fixed

- Verify a lost email-change response and real token invalidation restore a usable editor from profile and registration review, then finish with the original request and account (#227).
- Resume interrupted signup from a saved non-secret intent, preserve one identity and owned QR object, and recover setup through normal customer sign-in (#207).

- Assert the owner statistics preview rejection after October 15 instead of expecting a preview outside the permitted season.

## [2026.09.0-beta.3] - Unreleased

### Added

- Owner settings publication, access-denial, and conflict tests against explicit emulator fixtures.
- Browser coverage for account recovery and application update behavior.

### Fixed

- Select disabled Ionic navigation tabs by destination after hydration removes their IDs.

## [2026.09.0-beta.2] - Unreleased

### Added

- Add shared season setup for deterministic registration windows.
- Expand public and admin browser assertions for access controls, check-in, registration, reporting, scheduling, email templates, and refresh behavior.

### Changed

- Improve test isolation, fixture reuse, failure artifacts, and workflow path coverage.

## [2026.09.0-alpha.2] - Unreleased

### Added

- Browser coverage for signup language, fresh-session restoration, and persisted language changes.
- Spanish template import, save/reload, JSON/HTML export, and invalid-import preservation coverage.

## [2026.09.0-alpha.1] - Unreleased

### Added

- Add browser cases for data refresh, offline recovery, concurrent operations, lost responses, appointment changes, and owner-status recovery.
- Add leading-zero ZIP signup and staff-search regression coverage.
- Requirements-traced public registration lifecycle and staff access/control
  scenarios.
- Stable mobile e2e selectors and reusable registration helpers.
- Separate public and admin emulator orchestration from the workspace root.

### Changed

- Use supported role/owner claims and string ZIP fixtures.
- Retain failure traces with retries disabled.
- Update test guidance to use signup referral selection, existing helpers, and matching E2E configuration and ports.
- Organized specs by public/admin feature.
- Reduced Playwright execution to one Pixel 5 mobile Chromium project and one
  worker.

## [2025.0.0] - 2025-11-09

### Added

- **Initial Release**: New Playwright-based end-to-end testing framework
- Test fixtures for Firebase emulator setup
- Account creation and auto-login test suite
- Example test suite for reference
- Comprehensive test reporting
- UI mode for interactive test development
- Debug mode for troubleshooting tests
- Codegen support for test generation

### Configuration

- Playwright configured with Chromium, Firefox, and WebKit browsers
- Test environment configured for local development
- Emulator integration for isolated testing
- Screenshot and video capture on failure
- Parallel test execution support

---

## Previous Versions

This is the initial release of the E2E testing package.
