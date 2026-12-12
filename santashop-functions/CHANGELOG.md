# Changelog - @santashop/functions

## [Unreleased]

### Added

- Add authenticated shopper status reads and admin/owner status and audit callables for the shopper-access UI. Existing Firestore and Storage rules and registration permissions are unchanged.

## [2026.10.36] - 2026-12-12

### Added

- Add an administrator-only read-only callable for aggregate check-in timing.

## [2026.10.35] - 2026-12-08

### Changed

- Enforce shopper access at check-in and identify review cancellations; allow the Check-In role to use on-site registration.

## [2026.10.34] - 2026-11-19

### Changed

- Run nightly Registration Review with a one-time bounded backfill, processed-revision markers, and no separate keys. Keep shopper bans active by default.

## [2026.10.33] - 2026-11-18

### Changed

- Update Firebase, AWS SDK, runtime utilities, and Functions build and test tooling within their current major versions.
- Adopt the Firebase CLI's upstream handling of empty Cloud Tasks IAM policies and update the deployment artifact gRPC override.

## [2026.10.32] - 2026-11-17

### Changed

- Allow Registration Reviewers to manage email bans; retain the private email ban table across seasonal resets and verify Firebase Auth is disabled when banning.
- Capture daily registration snapshots only from November 14 through December 20 in the shop time zone; continue refreshing aggregate statistics year-round.

## [2026.10.31] - 2026-11-17

### Changed

- Run all Registration Review emulator suites in the normal integration command with isolated fixtures and shared loopback guards.
- Test email timeout cancellation without waiting for the production timeout and reduce yearly-reset fixture size while preserving pagination boundaries.
- Stabilize the public-settings authentication mock so unit tests cannot fall through to real Google credential discovery.

## [2026.10.30] - 2026-11-17

### Changed

- Validate action-specific Registration Review reason codes and reject shopper email for child changes.

## [2026.10.29] - 2026-11-16

### Added

- Add gated review case management, incremental overnight matching, reversible registration actions, and optional bilingual notifications.

## [2026.10.28] - 2026-11-16

### Fixed

- Allow eligible shoppers to join the waiting list during maintenance without changing booking, account eligibility, or email rules.

## [2026.10.27] - 2026-11-09

### Fixed

- Await validated public settings before new signup and registration mutations, with a bounded deadline and no stale or build-default admission.
- Preserve completed mutation replay, authenticated signup recovery, and existing no-op paths during settings outages.
- Keep informational settings reads cached and validate campaign-start settings independently of its preview.
