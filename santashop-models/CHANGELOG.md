# Changelog - @santashop/models

All notable changes to the shared models library will be documented in this file.

## [2026.09.0-beta.19] - 2026-12-19

### Changed

- Isolate and prove the waiting-list decision for every combination of registration, membership, settings and availability while preserving the public API.
- Verify the owner, admin, check-in and registration-review permission rules with Lean.

## [2026.09.0-beta.18] - 2026-12-14

### Changed

- Share appointment identity and availability, child age groups, registration review contracts, and seasonal configuration checks across clients and Functions.
- Distinguish rescheduled appointments from unchanged selections when a slot ID is reused.

## [2026.09.0-beta.17] - 2026-12-12

### Added

- Define the aggregate check-in timing report contract.

## [2026.09.0-beta.16] - 2026-12-08

### Changed

- Record and recognize Registration Review cancellation provenance.

## [2026.09.0-beta.15] - 2026-11-18

### Changed

- Update TypeScript runtime helpers and shared library build tooling within their current major versions.

## [2026.09.0-beta.14] - 2026-11-17

### Changed

- Share Registration Review reason codes and support the same-children, both-parents reason in access audits.

## [2026.09.0-beta.13] - 2026-11-16

### Added

- Add the Registration Review delegation role for administrators.

## [2026.09.0-beta.12] - 2026-10-23

### Added

- Allow staff to resolve a targeted email recovery from its queue ID without a customer ID. Ordinary resend requests still identify the customer (#211).

- Add the account-scoped email-change request with an operation ID and expected current address (#227).

- Separate event-reminder admission and delivery timestamps from confirmation status (#226).

## [2026.09.0-beta.3] - Unreleased

### Added

- Complete public-settings schema validation, release defaults, configuration status, and owner callable contracts.

## [2026.09.0-alpha.2] - Unreleased

### Added

- Optional customer language preferences and the authenticated preference-update request.
- Template language, cancellation delivery fields, plain text, seasonal review state, and versioned transfer-package contracts.

## [2026.09.0-alpha.1] - Unreleased

### Changed

- Require string ZIP values in account creation and profile update requests.
- Name demographic date/time statistics by purpose and retain their schema separately from appointment reservation counters.

### Removed

- Remove unused profile-version and migration fields, the referral-update request, and the unused second email queue identifier.

## [2025.0.0] - 2025-11-09

### Changed

- **Breaking**: Migrated to ESLint flat config format
- Updated peer dependencies to match workspace versions
- Improved build configuration

### Removed

- Legacy `.eslintrc.json` configuration

### Fixed

- Resume interrupted signup from a saved non-secret intent, preserve one identity and owned QR object, and recover setup through normal customer sign-in (#207).

- Bound email event processing to thirty minutes and three preparation attempts, recover temporary pre-send failures, and provide one targeted confirmation recovery with explicit uncertain-delivery acknowledgement (#211).

- Preserve one on-site family submission across retries, prevent duplicate check-ins and totals, and keep uncertain submissions available for recovery (#206).

- Type definitions and exports
- Build output consistency

---

## Previous Versions

### [1.0.0] - Previous Release

- See git history for changes prior to 2025.0.0
