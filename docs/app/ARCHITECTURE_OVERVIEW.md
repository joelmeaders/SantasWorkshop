# Customer application architecture

The customer application uses standalone Angular with shared Lit controls, Firebase Auth,
Firestore Lite, Cloud Functions, and Firebase Storage. Shared services are in
[core](../../santashop-core/README.md). See [shared models](../../santashop-models/src/index.ts) for record contracts. Trace a journey from the [route definitions](../../santashop-app/src/app/app.routes.ts) through [backend mutations](../function-call-map.md#customer-mutations-and-configuration), then run the [customer checks](../../santashop-app/README.md).

## Routes and workflow

| Route | Behavior |
| --- | --- |
| `/` | Account entry, sign-in, and password reset |
| `/sign-up` | Account creation, required referral selection, and legal acceptance |
| `/pre-registration/overview` | Child editing, appointment selection, review, and submission |
| `/pre-registration/confirmation` | Submitted registration, QR image, appointment changes, and cancellation |
| `/pre-registration/profile` | Account information, email, and password controls |

The [registration routes](../../santashop-app/src/app/features/pre-registration/pre-registration.routes.ts)
belong to the authenticated shell. Completion guards wait for the
registration read before choosing overview or confirmation. The check-in guard
restricts access after check-in. `ApplicationService` coordinates the display
language, announcements and blocking notices.

Pages read signals and forward actions. They handle focus, scrolling and other
view interactions. Services own the forms and workflow decisions. For example,
`AccountEntry` handles sign-in and `SignUpPageService` handles account creation.
`ShopperSession` owns the authenticated shell. `AuthService.session` changes on
each sign-in or sign-out so a late reply cannot update a later session.

## Data and mutations

`newAccount` validates account and referral fields, creates the Auth identity,
and writes `users/{uid}` and `registrations/{uid}`. It generates the QR image at
`qrCodeStoragePath` and records generation success or failure. The client loads
`CustomerDatabase` on sign-in. Language restoration and registration share
the Firestore Lite client.

`PreRegistrationService` shares registration reads across views. Each view's
`RegistrationDetails` derives the children, booking and submission state from
the latest record. Identity changes clear the previous record immediately.
Refreshes stop when the last view closes.

`RegistrationWorkspace` saves draft edits, validates the selected appointment
and submits through `completeRegistration`. The updated record and callable response
can arrive in either order. Only one opens the ticket. `RegistrationTicket`
checks whether appointment changes or cancellation are available. The QR
image loads only when the record has a storage path. `ProfilePageService`
handles account edits and reauthentication.

The app reads the registration again after each mutation, including when the
response is lost. The overview and ticket refresh once a minute while visible
and online. A one-time check at sign-in detects an existing check-in. After
that, the registration read detects check-in and stops automatic refreshes.

Change Appointment loads on open. While there is no other bookable time it
checks once a minute. The first available alternative, closing the dialog or
check-in stops these checks. Active reads resume on return to the tab or
reconnection. Shopper access checks run at sign-in, on protected navigation
and on return to the tab. The disabled notice has no polling timer.

Firestore rules restrict customer writes. Server handlers enforce privileged
mutations independently of route guards. ZIP values are strings. Customer
records use the shared model directly without a profile-version field.

## Email and appointment availability

Templated email references a published template by `templateKey`. Published
revisions define SES template names and placeholder mappings. Missing keys or
unpublished templates fail explicitly. QR placeholders use `qrCodeUrl`. Cancellation selects a published localized template when available, with a
localized plain-text fallback. Isolated load-test mode records simulated receipts without SES delivery.
The email trigger runs on queue-document creation; rewriting an existing queue
document does not create another trigger event. SES acceptance does not prove
recipient delivery.

Appointment availability is recalculated by a scheduled function. Operators
manually increase its frequency during high demand. Capacity is a soft limit;
overbooking is acceptable. Registration statistics and schedule counts have
different aggregation purposes and remain separate.

## Configuration and validation

The root configuration generators use explicit environment prefixes. See
[configuration](../SECRETS_AND_CONFIGURATION.md) and
[testing](../testing/e2e.md). Build shared models and core before the app.
Unit tests cover services, composables, forms and guards. [Storybook](../storybook.md)
covers view interactions. Emulator browser tests cover the customer journey. Emulator evidence does not establish hosted behavior.

See [workflow](diagrams/public-app-workflow.mmd) and
[data flow](diagrams/data-and-function-flow.mmd).
