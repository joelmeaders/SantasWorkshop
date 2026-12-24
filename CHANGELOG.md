# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to a versioning scheme of `year.minor.patch`.

## [Unreleased]

## [2026.12.20] - 2026-12-19

### Added

- Verify the shared waiting-list eligibility and opt-out rules with PDD Kit and Lean.
- Check the annual reset protocol with TLC in the Functions PR workflow.
- Verify registration email delivery, signup recovery, registration receipts, staff grants, review block matching, and check-in consistency in Functions PR checks.
- Replay recorded registration email worker traces through TLC.
- Verify signup token ownership through lease expiry, takeover, and completion.

### Fixed

- Prevent malformed provider status codes and invalid rejection generations from authorizing another waiting-list email.
- Require reset retries to hold the operation lock and protect running owner jobs from a lost queue acknowledgement.
- Preserve recorded reset completions and repair legacy registration email recovery.

## [2026.12.19] - 2026-12-19

### Changed

- Replace ZXing with oqr-scanner for staff ticket scanning while preserving camera selection and manual entry.

## [2026.12.9] - 2026-12-19

### Changed

- Use Firestore Lite in both apps and shared core. Check every production JavaScript chunk for the full Firestore SDK.
- Refresh active customer registrations once a minute until check-in. Load staff schedules on demand and check running owner jobs every five seconds.

## [2026.12.8] - 2026-12-16

### Changed

- Use signals for presentation in registration and admin. Keep workflows, data access and cancellation in shared services and feature-specific state.
- Load customer data clients and staff report dependencies only where needed. Exercise workflow decisions directly and keep interactions in Storybook and end-to-end tests.

## [2026.12.7] - 2026-12-16

### Changed

- Replace Ionic in registration and admin with shared Lit controls and native HTML. Lower both initial bundle budgets and check the shared UI in Storybook.

## [2026.12.6] - 2026-12-14

### Changed

- Consolidate shared registration, reporting, accessibility, and delivery code across the customer app, staff app, and Functions.
- Share configuration checks, CI selection, email template generation, service worker checks, and load scenarios.
- Give each simulated on-site registration a unique submission ID and keep account credentials out of the family record.

## [2026.12.5] - 2026-12-13

### Changed

- Raise the Functions unit test minimum for function coverage to 80% and add regression tests for registration review, shopper access, and waiting list settings.
- Consolidate repeated examples into property tests for both apps, shared services, Functions, and CI target selection. Check both appointment pickers against the same generated schedules.
- Test TypeScript behavior without rendering app templates. Check UI interactions in Storybook and stabilize the booking clock and staff search in Playwright.
- Organize contributor instructions, package guides and operational references by task. Document test selection and coverage comparisons. Replace the E2E-only skill with an indexed Angular and Ionic frontend skill.

## [2026.12.4] - 2026-12-12

### Changed

- Load the Admin scheduled-versus-actual report automatically below Shopper Check-Ins.

## [2026.12.3] - 2026-12-12

### Added

- Compare scheduled and actual Admin check-ins, show registration details on blocked scans, and strengthen the shared test suites.

## [2026.12.2] - 2026-12-11

### Changed

- Make required fields clearer in Admin on-site registration.

## [2026.12.1] - 2026-12-10

### Changed

- Version-only Admin release to validate the emergency production procedure.

## [2026.12.0] - 2026-12-10

### Changed

- Check for application updates every five minutes without interrupting the current page.
- Add an owner-approved emergency production release option that skips release tests and TEST deployment while retaining production approval and build checks.

## [2026.11.33] - 2026-12-08

### Fixed

- Add an accessible OK button to check-in error alerts so staff can dismiss them and return to scanning.

## [2026.11.32] - 2026-12-08

### Changed

- Block check-ins for accounts with review issues, explain review cancellations, allow Check-In staff to register on site, and correct event email parking directions.

## [2026.11.31] - 2026-11-22

### Changed

- Show registration submission times in Registration Review and put the earlier submission first.

## [2026.11.30] - 2026-11-19

### Changed

- Enable nightly Registration Review by default. Build the queue from saved match classifications, reuse analyzed roster revisions, and limit the first-season backfill.

## [2026.11.29] - 2026-11-19

### Fixed

- Add a Log out button to the bottom of the Admin sidebar.

## [2026.11.28] - 2026-11-19

### Changed

- Guide first-time Registration Review staff through finding a case, comparing registrations, and saving the outcome. Clarify what each action changes and when an email is queued.
- Add interactive, email-free child editing, removal, and restoration to the Registration Review Storybook practice case.

## [2026.11.27] - 2026-11-18

### Changed

- Recalibrate startup bundle size limits for Angular's corrected shared-chunk accounting and the measured dependency update growth.
- Read Angular's renamed browser-stats.json output in bundle analysis and the admin CI verification gate.
- Update workspace dependency catalogs, transitive overrides, and the lockfile to the latest compatible minor and patch releases within their existing major versions.
- Use Node.js 24.22.3 and pnpm 10.34.9 consistently in local tooling and CI.
- Use the Firebase CLI's upstream Cloud Tasks IAM fix instead of the version-specific compatibility wrapper, retaining deployment guards and regression coverage.

## [2026.11.26] - 2026-11-17

### Changed

- Let Registration Reviewers ban an email after cancellation. Preserve bans across annual resets and disable banned shopper accounts.
- Capture daily registration snapshots only from November 14 through December 20 in the shop time zone; continue refreshing aggregate statistics year-round.
- Rename the bottom Check-in action to Cancel Registration and remove the Shopper Access section from Check-in.

## [2026.11.25] - 2026-11-17

### Changed

- Include Registration Review integration suites and previously omitted tooling tests in ordinary CI validation.
- Replace the real email timeout delay with controlled cancellation and reduce reset fixtures while preserving pagination and retention checks.
- Keep public-settings unit tests isolated from real Google authentication through a stable provider mock.
- Remove obsolete browser delays, require the requested appointment, and strengthen registration, staff-access, query, and subscription assertions.
- Verify shared Firebase wrappers release their SDK listeners after completion, errors, and cancellation.
- Typecheck browser tests before CI setup and align their TypeScript library with the supported Node runtime.

## [2026.11.24] - 2026-11-17

### Changed

- Run desktop and mobile Storybook visual checks concurrently and install only the Chromium headless shell in CI.
- Reuse shared library builds within UI validation and release jobs while preserving standalone build commands and release checks.

## [2026.11.23] - 2026-11-17

### Changed

- Group Registration Review actions by registration and child, use structured reasons, and keep child changes email-free.

## [2026.11.22] - 2026-11-16

### Added

- Add an opt-in, permissioned Registration Review queue in the Admin app, with overnight detection, private notes, and audited shopper actions.

## [2026.11.21] - 2026-11-16

### Fixed

- Correct self-service cancellation instructions in English and Spanish confirmation and reminder email starters.

## [2026.11.20] - 2026-11-16

### Fixed

- Route staff password-reset requests from Admin Hosting to the existing password-reset function.

## [2026.11.17] - 2026-11-16

### Fixed

- Allow eligible signed-in shoppers to join the waiting list during maintenance. Hide the shopper access action on admin registration review.

## [2026.11.16] - 2026-11-15

### Fixed

- Route the deployed shopper and admin access calls to Firebase Functions instead of the app shell.

### Added

- Test that warm Firebase handlers keep each household’s draft, submission and logs separate across requests.

## [2026.11.15] - 2026-11-15

### Added

- Let admins and owners disable or re-enable shopper access from a submitted registration's review page, with a required reason and an audit record. Check-in-only staff do not get these controls.
- Show a bilingual disabled-account notice with a copyable support email address. The shopper restriction applies in the app UI only; existing Firebase access rules are unchanged.
- Preview shopper notices and admin review states in Storybook with demo data.

### Fixed

- Give Manage Account form fields a white background in light mode.

## [2026.11.14] - 2026-11-14

### Fixed

- Show white shopper sign-in fields and keep the floating email label visible on password reset.
- Show progress for shopper password reset requests and prevent repeated submissions.
- Restyle the reset confirmation, add 10px of space above it, and explain when to expect the email and when to check spam.
- Wait for initial settings to settle before showing a shopper closure notice.
- Use a direction-neutral alert icon in the final registration step reminder.
- Give appointment times a white background while keeping the date headers tan.

### Changed

- Align the shopper and admin app versions with the November 14 release.

## [2026.10.30] - 2026-11-11

### Added

- Add bilingual self-service admin password recovery using the existing rate-limited, account-private reset endpoint, available without sign-in or registration access.

## [2026.10.29] - 2026-11-11

### Fixed

- Submit admin sign-in from the password field with Enter using the form submit path.
- Restore HTML editor styling in Ionic slotted layouts, including dark mode.
- Distinguish the current delivery template from older published templates and drafts.
- Remember the chosen scanner camera in this browser across scans and reloads, without overwriting it during automatic camera startup or reset.

### Changed

- Use clearer English and Spanish admin instructions while preserving duplicate-scan warnings and distinguishing queued email from confirmed delivery.

## [2026.10.28] - 2026-11-10

### Changed

- Clarify English and Spanish shopper emails with age-proof examples, birth-certificate copy/photo guidance, alternate-adult requirements, free parking, and RTD trip information.
- Explain email-address sign-in, password privacy, appointment availability preview, and the absence of shopper self-cancellation without changing runtime fields or cancellation semantics.
- Assert registration and RTD links independently in email preview stories and refresh reviewed local and hosted Windows waiting-list preview baselines.

## [2026.10.27] - 2026-11-09

### Fixed

- Await validated public settings before new signup and registration mutations, with a bounded deadline and no stale or build-default admission.
- Preserve completed mutation replay, authenticated signup recovery, and existing no-op paths during settings outages.
- Keep informational settings reads cached and validate campaign-start settings independently of its preview.

## [2026.10.26] - 2026-10-26

### Fixed

- Refresh reviewed waiting-list email preview baselines for the confirmed 2026 dates, address, and parking directions.
- Use confirmed 2026 shop dates, address, and parking directions in English and Spanish appointment and waiting-list email starters without asserting general shopping hours.
- Preserve runtime registration links and cancellation semantics, require seasonal review for dated waiting-list starters, and add starter-content regression tests.
- Enforce account-creation, maintenance, and weather controls before new public signup writes. Preserve authenticated setup recovery and the signup runtime identity, with narrowly scoped access to the private settings gateway.

### Changed

- Release the confirmed 2026 event details: 1812 35th Street, Denver, CO 80216, parking off Brighton Blvd., and December 11, 12, 14, and 15.
- Advance the affected packages to stable version `2026.10.26`.

## [2026.09.0-beta.12] - 2026-10-23

### Fixed

- Supply the email recovery signal in customer Storybook fixtures so account settings render and their behavior and visual checks can run (#227).
- Restore the email recovery editor and target after verified sign-in recovery, clear its password, and preserve teardown for genuine sign-out or account changes (#227).
- Recover the original account after an email change invalidates its Firebase session, without losing the operation ID or original failure (#227).
- Reconcile the original submitted ticket after a successful cancellation retry before delayed snapshots arrive (#213).
- Make an email's original preparation non-sendable when reserving recovery, and reject stale names or QR paths before consuming the recovery allowance (#211).

- Resume interrupted signup from a saved non-secret intent, preserve one identity and owned QR object, and recover setup through normal customer sign-in (#207).

- Bound email event processing to thirty minutes and three preparation attempts. Recover one current failed message with explicit uncertain-delivery acknowledgement, reject replaced requests, and let staff recover cancellation mail by queue ID without an active search index (#211).

- Preserve cancellation and appointment-change request identities during recovery. Stop dispatch after identity changes during dialogs or registration reads, and replay old successes without changing newer bookings (#213).

- Preserve one on-site family submission across retries, prevent duplicate check-ins and totals, and keep uncertain submissions available for recovery (#206).

- Bound each SES payload to one transport attempt and a 25-second send budget. Keep uncertain deliveries for review instead of automatically resending (#210).

- Keep owner-operation browser validation valid after October 15 by checking the seasonal statistics rejection.

- Recover incomplete email changes with saved account-scoped intents, verified outcomes, safe retries, and an editor that stays available for recovery (#227).

- Keep confirmed registrations eligible for one event reminder, with matching owner previews, concurrent admission, and historical queue checks (#226).

- Require authentication within five minutes before changing an account email, reject invalid authentication times, and refresh the client token before the request (#225).

## [2026.09.0-beta.11] - 2026-10-12

### Changed

- Advance the workspace and admin application to `2026.09.0-beta.11`.
- Use compact admin layouts and expandable schedule controls.

## [2026.09.0-beta.10] - 2026-10-07

### Changed

- Advance the workspace and customer application to `2026.09.0-beta.10`.
- Require explicit user approval for every merge and a version bump with matching changelog entries in every PR.

### Fixed

- Hide expired appointment choices in the registration and rescheduling pickers, including while a picker stays open, and reject selections whose start time has arrived.

## [2026.09.0-beta.9] - 2026-10-02

### Changed

- Advance the workspace and both applications to `2026.09.0-beta.9`.

### Added

- Let existing customers opt in to capacity notifications when no future appointment is available, and leave at any time. Booking or completing registration clears membership.
- Add owner controls and manual bilingual waiting-list campaigns with frozen audiences, templates, resumable processing, and separate delivery receipts. Both controls default to disabled.

### Fixed

- Preserve current email links and admin styling when integrating the waiting list. Block its SES calls during TEST email isolation and prevent delayed enqueue errors from pausing a newer campaign attempt.
- Normalize omitted Cloud Tasks IAM bindings during CI deployment with Firebase CLI 15.29.0. Preserve existing policies and deployment guards.
- Select Firestore rules and indexes when their shared deployment entrypoint changes.
- Wait for admin preferences to finish closing before the browser test reopens them.

## [2026.09.0-beta.8] - 2026-09-20

### Changed

- Advance the workspace and admin application to `2026.09.0-beta.8`.
- Restyle the admin application with responsive neumorphic surfaces, navigation, forms, dialogs, reports, and staff tools.
- Keep main-screen actions aligned with check-in, admin, and owner permissions.

### Fixed

- Remove Ionic form underlines and empty helper strips, including the line above validation messages.
- Restore the check-in staff preview after its role-change test so it does not display owner actions.

## [2026.09.0-beta.7] - 2026-09-17

### Changed

- Advance the workspace and customer application to `2026.09.0-beta.7`.
- Open the appointment picker directly from the ticket, with friendly English and Spanish guidance that the current booking remains until a new appointment is selected.
- Explain when all other appointments are full and provide a Facebook button that opens the Denver Santa Claus Shop page in a new window.
- List accepted age-proof examples on the ticket: birth certificates or copies, birth notifications, school IDs, report cards, school forms, and medical forms.

### Fixed

- Distinguish loading and unavailable appointment data from a full schedule. Do not count the current appointment as an alternative.

## [2026.09.0-beta.6] - Unreleased

### Changed

- Select CI tests and TEST deployments by affected application, shared dependency, or backend input. Keep test-only changes from deploying code, and scope Storybook and production evidence to the selected application.

- Direct registration Help to Facebook messaging in English and Spanish. Use Ionic round social buttons with evergreen backgrounds and contrasting Facebook/Instagram logos on all home states.

- Advance the workspace and both applications to `2026.09.0-beta.6`.
- Collect passwords once during signup and password changes. Add translated Show/Hide controls to customer password fields while preserving the deployed signup API contract.

### Fixed

- Keep the last referral choices reachable and use the available help-sheet width.
- Clear email-change reauthentication passwords when the new address is edited and request no autofill.
- Block invalid account submissions and clear password fields after a successful change.
- Preserve open Ionic sheets during visual screenshot capture.

## [2026.09.0-beta.5] - Unreleased

### Added

- Add English and Spanish throughout the admin interface, with separate device preferences and live translation of open dialogs.
- Add System, Light, and Dark admin appearance settings, applied before the first screen appears.
- Add a typed analytics event contract, bounded error categories, active-language context, and registration journey and recovery events.
- Add calculation timestamps, current registration outcomes, retained daily snapshots, and observed profile-creation trends to yearly reports.
- Add accessible report tables and aggregate CSV downloads with spreadsheet-formula escaping.
- Cover older reports, unavailable calculations, analytics failures, and report downloads with regression tests.

### Changed

- Keep the admin quick-action bar visible on scanner, report, and desktop screens; reduce the header to one row and remove duplicate form underlines.
- Hide reservation and staff-account actions when the signed-in role cannot perform them.

- Redesign the admin app for phones with Home, Check-in, and Search navigation, a desktop sidebar, neutral surfaces, and accessible controls.
- Localize displayed report dates, numbers, and status labels while preserving stored data, CSV contracts, and unavailable historical calculations.
- Advance the workspace and both applications to `2026.09.0-beta.5`.
- Keep legacy report totals readable and label missing new calculations and timestamps as unavailable.
- Keep charts above report tables, use Shoppers for customers, and explain table labels in smaller text.
- Isolate analytics initialization and delivery failures from application startup and business operations.

### Fixed

- Use a valid error event name and exclude raw error messages and customer record identifiers from analytics.
- Distinguish attempted, successful, and failed operations, and record email dialog confirmation only when confirmed.
- Count all stored user profiles and group missing ZIP and referral data independently.
- Include remaining ZIP codes in the registration chart's Other slice.
- Remove capacity calculations from past-year reports and reports without appointment-slot records; retained stats remain readable after the annual reset.

## [2026.09.0-beta.4] - Unreleased

### Added

- Add the independent `santashop_email_sending_enabled` Remote Config control for all application email senders, with a three-minute cache and sending blocked when the setting is unavailable.
- Record suppressed queued emails as terminal so re-enabling delivery does not send an accumulated backlog.
- Add an explicit test-only load deployment mode and guarded network retirement instructions.

### Changed

- Resolve selected releases to immutable commits and automatically verify production evidence, removing manual run IDs, repeated commit approval, and test-skip inputs.
- Run each selected PR browser suite once, on separate customer and staff runners, after unit and build checks. Cancel obsolete validation runs including Functions checks.
- Require both isolated browser suites before Functions test deployment and verify each suite's exact-commit evidence during release reuse.
- Keep app-only validation scoped when a change also updates known documentation or the root changelog.
- Advance the workspace and both applications to `2026.09.0-beta.4`.
- Restore SES credentials and ordinary networking for normal test deployments, and restore the seasonal appointment-counter schedule.
- Deploy the isolation probe only in load-test mode and consolidate load procedures and runtime support under `scripts/load`.
- Keep validation credentials separate from deployment credentials; ordinary PR checks do not require running load infrastructure.

## [2026.09.0-beta.3] - Unreleased

### Added

- Owner-only App settings with bilingual notices, validated publishing, version conflicts, and publication audit logs.
- Remote Config migration candidates, release defaults, dedicated runtime identities, and quota/IAM release checks.
- Friendly application update prompts, including a reload-required recovery state.

### Changed

- Advance the workspace and both applications to `2026.09.0-beta.3`.
- Share backend Remote Config refreshes through a private reader to fit the supported quota without reducing customer-function capacity.
- Deploy and verify the private reader before configuring its callers, and include owner settings callables in release inventory checks.
- Add an opt-in manual deployment mode that skips automated tests for test or production while retaining build and environment checks.
- Move customer, staff, and backend public controls from Firestore to one unconditional Remote Config JSON parameter.
- Retain valid cached settings or release defaults through transient configuration failures, with real-time activation and bounded retries.
- Improve service-worker caching, form recovery, and browser QA coverage.
- Keep existing operation rules and the legacy settings document; older clients must upgrade to receive new settings.

### Fixed

- Route owner settings requests to their callable functions and use the initialized Admin SDK instance.
- Recover silently stalled configuration streams with a visible-page fallback fetch.
- Dismiss cleared operational notices in production builds and show cached closure settings at startup.
- Limit staff registration navigation and direct routes to administrators.
- Preserve confirmation codes and QR images when cancelling and registering again.
- Translate ZIP pattern-validation messages in English and Spanish.
- Permit service-worker fetches of authentication scripts and replace workers that retain the old policy.
- Wait for refreshed cancellation state before returning customers to registration.

## [2026.09.0-beta.2] - Unreleased

### Changed

- Advance the workspace and both applications to `2026.09.0-beta.2`.
- Run the complete Storybook validation in the normal customer and admin test gates.
- Keep the dedicated Storybook pull-request workflow focused on visual comparisons.
- Strengthen unit, emulator-integration, and browser test isolation, assertions, seasonal setup, and workflow coverage.
- Use Angular signals for local UI state across the customer and admin applications.
- Keep each registration's confirmation code and QR artifact stable across cancellation and later re-registration.
- Block the stable code while the registration is canceled, then allow it again after re-registration.
- Align cancellation requirements, test scenarios, and hosted-QA notes with the stable QR lifecycle.

## [2026.09.0-beta.1] - Unreleased

### Changed

- Advance the workspace and both applications to `2026.09.0-beta.1`.
- Create, edit, group, and display appointments in `America/Denver`, independently of the browser or server time zone.
- Derive schedule offsets from the named time zone instead of configuring a separate fixed UTC offset.

### Fixed

- Apply daylight-saving offsets to appointment dates and hourly slots.
- Keep a stored January 1 birthday unchanged when a customer reopens the child editor west of UTC.
- Keep staff activity timestamps as dates until display, and group appointment statistics by the Denver day.

## [2026.09.0-alpha.2] - Unreleased

### Added

- Six 2026 confirmation, reminder, and cancellation email starters in English and Spanish, with the original DSCS logo, mission, plain-text alternatives, and responsive QR tickets.
- Admin JSON/HTML template import and export, immutable language/type identities, unique SES names, and revision-level seasonal review checks.
- Saved customer email-language preferences, login restoration, translated save-error retry, and admin preregistration language selection.

### Changed

- Resolve outgoing templates and appointment dates from the current customer language, with English fallback and published-revision mappings.
- Route cancellation emails through the template system while retaining localized plain-text fallback.
- Increase email QR images from 216 to 432 pixels with proportional phone scaling.
- Advance the workspace and both applications to version `2026.09.0-alpha.2`.

### Fixed

- Prevent unpublished mappings from affecting outgoing email and prevent invalid imports from replacing editor drafts.
- Extend unit, emulator, and browser coverage for language persistence, template transfer, and publication checks.

## [2026.09.0-alpha.1] - Unreleased

### Fixed

- Queue each registration email request separately and guard against stale registration state.
- Refresh customer profile authentication state and localize customer dates and status messages.
- Correct admin sign-in feedback, referral saves, birthday edits, preregistration errors, and schedule field updates.
- Render email-template previews under the site security policy and validate supported placeholders.
- Preserve blocked concurrent check-in audit records and report complete check-in dates.
- Record hosted customer/admin QA results and deployment follow-up in `docs/testing/hosted-qa-2026-09-05.md`.

### Added

- Admin bundle-size guard and browser coverage for refresh, concurrency, disconnected reads, and owner-operation recovery.

### Changed

- Set the workspace and both application versions to `2026.09.0-alpha.1`.
- Defer admin Firestore loading until authenticated routes and add explicit server refresh for reports, staff, search, and scan-risk views.
- Require roles and owner authorization, canonical QR paths, string ZIP codes, published email templates, and target-prefixed build inputs.
- Update ESLint to version 10 and refresh architecture, configuration, and testing documentation.
- Restore all six changelogs with historical release entries.
- Make security audits informational in PR and deployment workflows. Keep findings in logs and job summaries without blocking later steps.
- Upgraded the Angular workspace to 22.1, Ionic Angular to the immutable Angular-22 dev build, Node.js to 24.18.0, and TypeScript to 6.0.
- Migrated application builds to Angular's esbuild application builder and removed Zone.js from the frontend runtime.
- Replaced frontend Karma/Jasmine tests with Angular's native Vitest runner in headless Chromium.

### Removed

- Remove the repository Angular developer skill and all reference files.
- Remove unused profile migration fields, the referral-update API, compatibility paths, historical email assets, and unused dependencies.

### Fixed

- Supply explicit local emulator settings to Functions PR and release browser-test steps.
- Resume owner-operation status polling with the same job ID after a read failure.
- Preserve leading zeros in account, registration, profile, and search ZIP codes.
- Correct E2E guidance for signup referral selection, role claims, configuration, ports, and failure traces.

## [2025.2.1] - 2025-11-15

### Added

- **Registration Capacity Insights**: Admin stats dashboard now surfaces "Capacity by Day" cards with donut charts so admins can see used, remaining, and overflow slots at a glance.
- **Test Helper Enhancements**: Added reusable FireRepoLite and PROGRAM_YEAR providers to simplify Angular admin component testing.

### Changed

- **Schedule Charts**: Each schedule bar chart now shows the total number of families for that day directly in the heading for faster scanning.
- **Admin Detection Logic**: Landing page admin toggle now keys off `meaders` email addresses to keep the new stats tooling limited to the intended team.

## [2025.2.0] - 2025-11-15

### Added

- **Admin Check-In DateTime Change**: Admins can now change registration date/time during the check-in review process
    - New "Change Date/Time" button on admin check-in review page
    - Date/Time modal component with accordion-grouped available time slots
    - Real-time availability display showing remaining spots for each time slot
    - Confirmation dialog when changing from existing reservation
    - Automatic email notification sent to registrant with updated date/time
- **Enhanced Firebase Functions**: Updated `changeRegistrationDateTime` function to support admin operations
    - Admins can change date/time for any registration (with proper permission checks)
    - Non-admin users can only change their own registrations
    - Prevents changes after check-in to maintain data integrity
- **Program Year Configuration**: Added `PROGRAM_YEAR` injection token to admin application
    - Centralized program year management (set to 2025)
    - Used by date/time selection to filter available slots
- **Firebase Hosting Rewrites**: Added `changeRegistrationDateTime` function to admin hosting configuration

### Changed

- **Review Page UI**: Updated check-in review page layout
    - Delete button now only shows when registration exists
    - Improved button text from "Cancel Reservation" to "Delete" for clarity
    - Date/time display now includes change button when reservation exists

### Fixed

- Removed duplicate batch.set call in `changeRegistrationDateTime` function

## [2025.1.0] - 2025-11-15

### Added

- **Registration DateTime Change**: Users can now change their registration date/time after initial submission
    - New modal component for selecting alternative date/time slots
    - Prevents changes after check-in to maintain event integrity
    - Sends updated confirmation email automatically
    - Admin control via `allowChangeRegistration` parameter
- **Core Services**: New `changeRegistrationDateTime` callable function for backend processing
- **App State Management**: Added `allowChangeRegistration$` observable to centralize admin controls
- **Translations**: Added new translation keys for date/time change feature (English & Spanish)
    - "CONTINUE", "SUCCESS" in common translations
    - "SELECT_DATETIME" in schedule section
    - Full set of confirmation change messages

### Changed

- **Code Formatting**: Applied Prettier formatting across entire codebase
    - Consistent indentation and spacing in all TypeScript, HTML, and SCSS files
    - Updated ESLint configurations for better formatting rules
- **Models**: Added `allowChangeRegistration` to `PublicParameters` admin interface
- **Functions**: Enhanced email template creation for registration confirmations

### Fixed

- Minor whitespace and formatting inconsistencies throughout the codebase
- Import statement organization and ordering

## [2025.0.1] - 2025-11-09

### Added

- **TimeSlot Pipe**: New custom pipe for formatting appointment time slots (e.g., "10AM - 11AM")
    - Displays start and end times for one-hour time slots
    - Supports timezone parameter for proper time zone handling
    - Includes comprehensive unit tests

### Changed

- **UI Improvements**: Updated time display formatting across registration flow
    - Date/time selection page now uses TimeSlot pipe for consistent formatting
    - Schedule card component uses TimeSlot pipe instead of raw date formatting
    - Submit page displays time slots in user-friendly format
- **Translations**: Updated infant toy messaging to be more inclusive
    - English: Changed from "gender neutral toys" to "toys for children ages 0-2"
    - Spanish: Updated to match new English messaging

### Removed

- Outdated face mask recommendation from event information page

### Fixed

- Test suite compatibility: Updated test mocks and helpers for better reliability
- Removed debug console.log statements from test environment configuration
- Fixed Auth mock to include `authStateReady` method
- Fixed Analytics mock to include proper app structure
- Fixed ActivatedRoute mock to include all required snapshot properties

## [2025.0.0] - 2025-11-09

### Added

- **E2E Testing**: New Playwright-based end-to-end testing framework (`santashop-e2e` package)
- **Workspace Support**: Migrated to pnpm with workspace configuration for better monorepo management
- **Test Helpers**: New shared test helper utilities in `test-helpers/` directory
- E2E test scripts for automated testing workflows
- Concurrent task execution support for parallel builds

### Changed

- **Breaking**: Migrated from npm to pnpm package manager
- **Breaking**: Updated to ESLint flat config format (eslint.config.js)
- **Dependencies**: Updated Angular to v20.3.10
- **Dependencies**: Updated Ionic to v8.7.9
- **Dependencies**: Updated Firebase to v11.10.0
- **Dependencies**: Updated all major dependencies to latest versions
- **Versioning**: Changed version scheme from semantic versioning to `year.minor.patch` format
- Improved build scripts with workspace-aware commands
- Enhanced CI/CD configuration for admin and app builds

### Removed

- Legacy `.eslintrc.json` configuration files
- Legacy `.eslintignore` files
- `package-lock.json` (replaced by `pnpm-lock.yaml`)

### Fixed

- Various TypeScript type errors and linting issues
- Build configuration inconsistencies across packages
- Import path optimizations

---

## Previous Versions

### [4.3.1] - Previous Release

- Last release using semantic versioning and npm
- See git history for details of changes prior to 2025.0.0
