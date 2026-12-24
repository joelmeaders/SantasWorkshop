# Changelog - @santashop/functions

## [Unreleased]

### Added

- Add authenticated shopper status reads and admin/owner status and audit callables for the shopper-access UI. Existing Firestore and Storage rules and registration permissions are unchanged.

## [2026.10.39] - 2026-12-19

### Added

- Record registration email worker traces from the emulator suite and replay them against the TLC model.
- Check signup token ownership with TLC and test late finalization and cleanup against a successor lease in the emulator.

### Fixed

- Treat malformed provider status codes as uncertain and require a positive, earlier rejection generation before retrying a waiting-list email. Verify both rules with Lean.
- Claim owner jobs transactionally so an enqueue error can only cancel a queued job. Reclaim the yearly-reset lock on retry and block a stale worker when a different reset owns it.
- Preserve known registration email acceptance and require explicit recovery acknowledgement for ambiguous provider errors.
- Stop signup recovery when timestamps or attempt counts are invalid and verify the recovery boundaries with Lean.
- Require a successful matching receipt before replaying a registration mutation.
- Verify that clearing a review block requires the active email and UID records to match the reviewed case and cancellation.
- Use the saved registration identity and ZIP code for check-in, including edited rosters. Verify the duplicate and statistics rules with TLC.
- Preserve completed owner jobs when the completion acknowledgement is lost.
- Repair legacy registration email recovery and prevent stale redeliveries from marking a completed send for review.

## [2026.10.38] - 2026-12-14

### Changed

- Consolidate check-in transactions, registration and search records, review decisions, reporting, staff access, and waiting list delivery.
- Await QR uploads and bulk writes, keep email retries tied to existing queue records, and retain replacement locks during recovery.
- Recheck the reviewed appointment before saving a booking and preserve retry receipts after a lost acknowledgement.

## [2026.10.37] - 2026-12-13

### Changed

- Raise the Functions unit test minimum for function coverage to 80% and add regression tests for registration review, shopper access, and waiting list settings.
- Generate staff validation inputs, permission combinations, authentication ages, duplicate scan intervals, and shopper access transitions.
- Replay registration receipts and check generated families across standard, edited, and on-site check-in. Exercise bilingual email delivery, reset throttling, public settings retries, and owner operation recovery across seasonal and backup deadlines.
- Share fixtures for staff accounts, email template revisions, and scheduled statistics.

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
