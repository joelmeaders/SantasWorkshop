# Changelog - @santashop/app

All notable changes to the main application will be documented in this file.

## [Unreleased]

## [2026.12.5] - 2026-12-19

### Changed

- Use one Firestore Lite client after sign-in. Refresh the registration after each edit, including lost responses.
- Refresh the overview and ticket once a minute until check-in. Check for an alternative appointment once a minute until one opens up. Check shopper access on sign-in, navigation and return to the tab.

## [2026.12.4] - 2026-12-16

### Changed

- Move account access, family edits, appointment review and ticket actions into services. Keep labels, announcements and ticket details in sync with the selected language.
- Defer the Firestore and ticket image clients, keep a single live registration after interrupted signup, stop listening on exit and ignore late results from earlier accounts.

## [2026.12.3] - 2026-12-16

### Changed

- Use native forms and Lit controls for account access, registration, appointments and tickets. Keep bilingual labels, keyboard navigation and touch gestures.
- Give the final review reminder its own space in high-contrast mode and at narrow widths. Move keyboard focus into the review from both buttons and return it when editing resumes.

## [2026.12.2] - 2026-12-14

### Changed

- Reuse signup and profile fields, password dialogs, appointment choices, and registration recovery.
- Keep keyboard access to child editing and appointment selection, including translated errors and consent.
- Close notices on account changes and stop stale actions even when the last registration view closes.

## [2026.12.1] - 2026-12-13

### Changed

- Check parent and child route decisions, identity changes, and simultaneous shopper restriction notices with generated inputs.
- Exercise startup, signup, profile changes, password handling, registration recovery, and cancellation retries with generated inputs.
- Check both appointment pickers against the same schedules for capacity, expired slots, and Denver day boundaries.
- Test registration, waiting-list consent, and account state directly. Cover form controls, keyboard navigation, and help links in Storybook.

## [2026.12.0] - 2026-12-10

### Changed

- Check for application updates every five minutes without interrupting the current page.

## [2026.11.18] - 2026-11-18

### Changed

- Recalibrate startup bundle size limits for Angular's corrected shared-chunk accounting and the measured dependency update growth.
- Read Angular's renamed browser-stats.json output when analyzing bundles.
- Update Angular, Ionic, Firebase, and shared build tooling within their current major versions.

## [2026.11.17] - 2026-11-17

### Changed

- Verify that appointment queries use both the current program year and enabled-slot filter.

## [2026.11.16] - 2026-11-15

### Fixed

- Send hosted shopper access checks to Firebase Functions so that valid shoppers can proceed after sign-in.

## [2026.11.15] - 2026-11-15

### Added

- Show a bilingual disabled-account notice after sign-in or when an open session refreshes. Include a copyable support email address and show cancellation guidance only for an active registration. This is a UI restriction, not a change to Firebase access rules.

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

## [2026.10.26] - 2026-10-26

### Changed

- Release the confirmed 2026 event details: 1812 35th Street, Denver, CO 80216, parking off Brighton Blvd., and December 11, 12, 14, and 15.
- Advance the affected packages to stable version `2026.10.26`.

## [2026.09.0-beta.12] - 2026-10-23

### Fixed

- Supply the email recovery signal in the shared profile story fixture so both account settings stories render (#227).
- Reopen the profile email editor after verified recovery from either customer flow, restore the target address, and require password re-entry without weakening account-change teardown (#227).
- Acknowledge only the original submitted ticket after successful cancellation recovery so the overview guard does not redirect to a stale ticket (#213).

- Resume interrupted signup from a saved non-secret intent, preserve one identity and owned QR object, and recover setup through normal customer sign-in (#207).

- Preserve cancellation and appointment-change request identities during recovery. Stop dispatch after an account change during dialogs or registration reads, and replay old successes without changing newer bookings (#213).

- Keep the email editor open after an incomplete email change so the customer can retry the same address (#227).

## [2026.09.0-beta.10] - 2026-10-07

### Changed

- Advance the customer application to `2026.09.0-beta.10`.

### Fixed

- Hide appointments whose start time has arrived in the registration and rescheduling pickers, including while a picker stays open.

## [2026.09.0-beta.9] - 2026-10-02

### Changed

- Advance the customer application to `2026.09.0-beta.9`.

### Added

- Add optional waiting-list consent and membership management to the registration overview and closure notices, including existing-account sign-in and bilingual guidance.

## [2026.09.0-beta.7] - 2026-09-17

### Changed

- Advance the customer application to `2026.09.0-beta.7`.
- Open the appointment picker directly from the ticket, with friendly English and Spanish guidance that the current booking remains until a new appointment is selected.
- Explain when all other appointments are full and provide a Facebook button that opens the Denver Santa Claus Shop page in a new window.
- List accepted age-proof examples on the ticket: birth certificates or copies, birth notifications, school IDs, report cards, school forms, and medical forms.

### Fixed

- Distinguish loading and unavailable appointment data from a full schedule. Do not count the current appointment as an alternative.

## [2026.09.0-beta.6] - Unreleased

### Changed

- Direct registration Help to Facebook messaging in English and Spanish. Use Ionic round social buttons with evergreen backgrounds and contrasting Facebook/Instagram logos on all home states.

- Advance the customer application to `2026.09.0-beta.6`.
- Remove password confirmation fields from signup and password changes. Add English and Spanish Show/Hide controls to signup, sign-in, and account password fields.
- Keep signup compatible with the existing backend and preserve exact password values, paste, and password-manager support.

### Fixed

- Keep all referral choices reachable within the registration modal.
- Use the available help-sheet width on desktop and mobile.
- Clear the email-change password when the new address is edited and request no automatic password filling.
- Reject invalid account submissions and clear password fields after a successful change.

## [2026.09.0-beta.3] - Unreleased

### Changed

- Advance the application to `2026.09.0-beta.3`.
- Receive public controls and bilingual notices through real-time Remote Config while retaining valid settings during outages.
- Add friendly update prompts and reload recovery, improve caching and account-form behavior, and expand browser QA coverage.
- Keep Firestore Lite in the startup graph and existing full Firestore features deferred.

## [2026.09.0-beta.2] - Unreleased

### Changed

- Advance the application version to `2026.09.0-beta.2`.
- Run the complete Storybook validation with the normal customer application test gate.
- Use Angular signals for component and page UI state.
- Strengthen unit and public browser coverage, assertions, and test isolation.
- Preserve the same confirmation code and QR artifact across cancellation and later re-registration.
- Block the code during cancellation and restore its use after re-registration.

## [2026.09.0-beta.1] - Unreleased

### Changed

- Advance the application version to `2026.09.0-beta.1`.
- Display and group appointments in Denver time, including daylight-saving changes.

### Fixed

- Preserve calendar birth dates when reopening a saved child in the editor.

## [2026.09.0-alpha.2] - Unreleased

### Added

- Save the selected language during signup and restore the customer preference on login.
- Persist signed-in language changes from both controls, with translated error messages and retry.

### Changed

- Advance the application version to `2026.09.0-alpha.2`.

## [2026.09.0-alpha.1] - Unreleased

### Changed

- Set the application version to `2026.09.0-alpha.1`.
- Use feature-based signup and pre-registration paths.
- Require stored canonical QR paths and string ZIP values.
- Update English and Spanish wording and customer architecture documentation.
- Report security audit findings without blocking PR or deployment workflows.
- Upgraded to Angular 22.1 and the Ionic Angular Angular-22 dev build.
- Uses the esbuild application builder and Angular's zoneless runtime.
- Unit tests now run with native Vitest in headless Chromium.

### Fixed

- Preserve leading zeros when creating accounts and updating profiles.

### Removed

- Remove profile-version providers and the UID-only QR-path fallback.

## [2025.0.1] - 2025-11-09

### Fixed

- Test suite compatibility: Fixed all spec files to use proper mock factories
- Removed debug console.log statements from environment.test.ts
- Updated test helpers with complete Auth mock (including `authStateReady`)
- Fixed Analytics mock to use proper factory pattern
- Enhanced ActivatedRoute mock with all required snapshot properties
- Fixed E2E test to remove unnecessary debug logging
- Improved service spec files with proper dependency mocking
- Fixed guard spec files to use factory-based mocks

## [2025.0.0] - 2025-11-09

### Added

- Comprehensive test helpers for improved testing
- E2E test coverage for critical user flows (account creation, registration)
- Enhanced accessibility features
- Better error handling and user feedback

### Changed

- **Breaking**: Migrated to ESLint flat config format
- **Breaking**: Updated to Angular 20.3.10 and Ionic 8.7.9
- **App State**: Refactored to use shared app state service from `@santashop/core`
- **Application Service**: Major refactoring for better state management
- **Guards**: Updated all route guards for improved reliability
- **Registration Flow**: Enhanced pre-registration and submission processes
- **Authentication**: Improved sign-in, sign-up, and password reset flows
- **Profile Management**: Better profile editing and email change workflows
- **Children Management**: Improved add/edit child functionality
- **Date/Time Selection**: Enhanced date and time slot selection UI
- **Navigation**: Updated menus and navigation components
- **Translations**: Updated internationalization files (en/es)

### Removed

- Legacy app-state service (moved to `@santashop/core`)
- Deprecated routing modules in favor of standalone routes
- Deprecated `.eslintrc.json` configuration

### Fixed

- Test suite compatibility with Angular 20
- Type errors across components and services
- Import path inconsistencies
- Component initialization issues
- Form validation edge cases
- Navigation state management

---

## Previous Versions

### [3.0.0] - Previous Release

- See git history for changes prior to 2025.0.0
