# Santa's Workshop Non-Functional Requirements

Use these constraints to review both applications, shared services and operating procedures. They cover quality and seasonal risk. They do not prescribe vendors, provide legal interpretations or establish unapproved service levels.

[Business outcomes](BUSINESS_REQUIREMENTS.md) · [Functional behavior](FUNCTIONAL_REQUIREMENTS.md) · [Acceptance scenarios](../testing/integrated-test-suite.md)

[Conventions](#conventions) · [Security](#security-and-authorization-requirements) · [Privacy](#privacy-consent-and-data-handling-requirements) · [Reliability](#reliability-resilience-and-recoverability-requirements) · [Integrity](#data-integrity-and-consistency-requirements) · [Performance](#performance-and-scalability-requirements) · [Availability](#availability-and-operational-continuity-requirements) · [Accessibility](#accessibility-usability-and-localization-requirements) · [Operations](#operability-configuration-and-deployment-requirements) · [Maintenance](#maintainability-and-architectural-sustainability-requirements) · [Seasonal rules](#seasonal-operating-model-requirements)

## Conventions

- Each requirement states a quality expectation or operational constraint the rebuilt service must satisfy.
- Where a numeric target has not yet been agreed, the requirement is expressed as a control or capability instead of an assumed threshold.

## Security and authorization requirements

| ID | Requirement |
| --- | --- |
| NFR-SEC-001 | The service must require authenticated identity for customer self-service workflows that access or change private registration information. |
| NFR-SEC-002 | The service must require authenticated identity and privileged authorization for staff workflows. |
| NFR-SEC-003 | The service must enforce privileged operations on the service side and must not rely solely on client-side controls. |
| NFR-SEC-004 | The service must include anti-abuse protection for externally exposed mutation endpoints. |
| NFR-SEC-005 | The service must enforce ownership-based access to customer profile and registration information. |
| NFR-SEC-006 | The service must restrict operational data used for staff-only workflows from customer access. |
| NFR-SEC-007 | The service must expose public operating parameters as read-only to end users. |
| NFR-SEC-008 | The service must separate customer-level authorization from staff-level authorization. |
| NFR-SEC-009 | The service must avoid treating convenience indicators as authoritative security decisions. |
| NFR-SEC-010 | The rebuild must preserve strong server-side validation of privileged mutation paths. |
| NFR-SEC-011 | The service must include abuse protections that reduce misuse such as repeated cancellation and re-registration, duplicate accounts, and false child registrations. |
| NFR-SEC-012 | The service must support role-based authorization within staff workflows so that reporting access can be granted to some staff while other staff remain limited to registration and check-in duties. |
| NFR-SEC-013 | Password-reset requests must use App Check outside emulators and a persistent, concurrency-safe rate limit that does not store the raw email address. |

## Privacy, consent, and data-handling requirements

| ID | Requirement |
| --- | --- |
| NFR-PRV-001 | The service must treat customer identity and family registration information as protected personal data. |
| NFR-PRV-002 | The service must preserve customer consent-related information where acceptance of terms, privacy, or similar policies is required. |
| NFR-PRV-003 | The service must preserve newsletter or outreach preferences as distinct customer choices. |
| NFR-PRV-004 | The service must distinguish between public configuration values and true secrets used for protected operations. |
| NFR-PRV-005 | The service must keep true secrets out of source-controlled documentation and public client artifacts. |
| NFR-PRV-006 | The service must preserve separation between test and production environments so that customer data and operational credentials are not mixed across environments. |
| NFR-PRV-007 | The service must expose only the minimum public configuration necessary for end-user experiences. |
| NFR-PRV-008 | The service must back up seasonal customer, registration, and check-in information before year-end purge operations are executed. |
| NFR-PRV-009 | The service must delete customer, registration, and check-in information at the end of each program year and must retain only seasonal statistics and reporting outputs across years. |
| NFR-PRV-010 | Password-reset delivery must not persist or log the reset link or the raw requested email address. |

## Reliability, resilience, and recoverability requirements

| ID | Requirement |
| --- | --- |
| NFR-REL-001 | The service must tolerate asynchronous dependencies such as outbound communication without blocking the main registration workflow. |
| NFR-REL-002 | The service must record enough state to determine whether registration-related communication was queued, sent, or failed. |
| NFR-REL-003 | The service must preserve registration continuity when a submitted reservation is changed, including enough prior context to support operations and counting. |
| NFR-REL-004 | The service must preserve recovery paths when a primary event-day lookup path fails. |
| NFR-REL-005 | The service must detect duplicate check-ins and avoid silently overwriting check-in history. |
| NFR-REL-006 | The service must support recurring operational processes that keep counts, reporting, and communications in sync with transactional workflows. |
| NFR-REL-007 | The service must support backup and recovery capability for critical operational data, including both database content and stored files. |
| NFR-REL-008 | The service must preserve operational visibility into failures affecting communications or recurring processes. |
| NFR-REL-009 | The service must support idempotent or duplicate-resistant seasonal administrative operations where repeat execution is plausible. |
| NFR-REL-010 | The service must ensure that a failed or retried background operation does not corrupt the primary registration lifecycle state. |
| NFR-REL-011 | The service must retry confirmation delivery when the failure condition is transient. |
| NFR-REL-012 | The service must record confirmation-delivery failures and retry attempts. |
| NFR-REL-013 | The service must alert customers within the service when confirmation delivery fails. |
| NFR-REL-014 | The service must create daily backups during the period leading up to the event and throughout the event itself. |
| NFR-REL-015 | The service must retain event-period backups for 30 days. |
| NFR-REL-016 | After the event, the service must create a full backup that is retained until it is manually removed. |
| NFR-REL-017 | The service must package backups as zip archives and provide a documented restoration process for those backups. |

## Data integrity and consistency requirements

| ID | Requirement |
| --- | --- |
| NFR-DAT-001 | The service must preserve a canonical relationship between customer identity, registration identity, and check-in identity. |
| NFR-DAT-002 | The service must validate business-critical lifecycle transitions such as registration completion, appointment changes, and check-in at an authoritative service boundary. |
| NFR-DAT-003 | The service must preserve program-year tagging on seasonal records that participate in scheduling or reporting. |
| NFR-DAT-004 | The service must preserve or replace support data structures required for fast lookup and reporting. |
| NFR-DAT-005 | The service must preserve validation sufficient to prevent ineligible or malformed child records from being treated as valid for submission or check-in. |
| NFR-DAT-006 | The service must preserve data-consistency guarantees around appointment changes, reservation submission, and check-in so operational counts remain trustworthy. |
| NFR-DAT-007 | The service must automatically validate draft registration changes before final submission and prevent invalid changes from being committed as complete. |
| NFR-DAT-008 | The service must provide staff lookup consistency that is immediate when practical and no worse than a few minutes after customer data changes. |
| NFR-DAT-009 | The service must preserve the confirmation identifier and QR artifact across cancellation and later re-registration, while blocking use during the canceled state. |
| NFR-DAT-010 | The service must maintain a dedicated cancellation record for every cancellation. |
| NFR-DAT-011 | The service is not required to provide special conflict-resolution handling for near-simultaneous customer and staff changes to the same registration. |

## Performance and scalability requirements

| ID | Requirement |
| --- | --- |
| NFR-PER-001 | The service must support responsive event-day lookup and check-in workflows appropriate for high-urgency operational use. |
| NFR-PER-002 | The service must minimize unnecessary initial-load burden in customer and staff experiences. |
| NFR-PER-003 | The service must support asynchronous processing for expensive or latency-sensitive downstream work such as communication delivery, exports, and reporting aggregation. |
| NFR-PER-004 | The service must protect critical recurring jobs from unsafe concurrent execution where overlapping runs would create race conditions. |
| NFR-PER-005 | The service must support high-urgency operator workflows during active event hours without depending solely on end-of-day or overnight processing. |
| NFR-PER-006 | The service must preserve separate paths for interactive business operations and background analytics so that reporting work does not slow down customer-facing registration flows. |
| NFR-PER-007 | The service must preserve capacity for seasonal spikes by bounding or isolating expensive background work. |
| NFR-PER-008 | The service is not required to guarantee strict hard-stop overbooking prevention or waitlisting during high-volume periods; appointment availability should remain as accurate as practical. |
| NFR-PER-009 | Recurring jobs that control appointment-slot availability must complete within one minute at most during peak registration and event-day operations. |

## Availability and operational continuity requirements

| ID | Requirement |
| --- | --- |
| NFR-AVL-001 | The service must support runtime operational shutdown modes without requiring a rebuild. |
| NFR-AVL-002 | The service must communicate shutdown or restricted-operation states clearly to users. |
| NFR-AVL-003 | The service must preserve the ability to continue event-day operations through alternate lookup paths when a primary confirmation artifact is unavailable or unusable. |
| NFR-AVL-004 | The service must support separation of test and production releases so behavior can be validated before promotion. |
| NFR-AVL-005 | The service must preserve environment-specific configuration and secret management so each deployment targets the intended environment safely. |

## Accessibility, usability, and localization requirements

| ID | Requirement |
| --- | --- |
| NFR-UX-001 | The rebuilt customer and staff experiences must preserve task-oriented workflows that minimize unnecessary steps for their primary users. |
| NFR-UX-002 | The service must preserve bilingual customer messaging support for at least English and Spanish. |
| NFR-UX-003 | The rebuilt customer and staff experiences must meet WCAG AA accessibility standards, and the service must define a testing approach that verifies conformance. |
| NFR-UX-004 | The service must present high-importance operational messages, error states, and recovery actions clearly for customers and staff. |
| NFR-UX-005 | The service must preserve recoverability for common user mistakes such as wrong credentials, duplicate account attempts, or failed lookups. |

## Operability, configuration, and deployment requirements

| ID | Requirement |
| --- | --- |
| NFR-OPS-001 | The service must preserve separate configuration flows for end-user configuration and protected operational secrets. |
| NFR-OPS-002 | The service must allow environment-specific generation or delivery of public-facing configuration. |
| NFR-OPS-003 | The service must allow environment-specific delivery of protected runtime configuration. |
| NFR-OPS-004 | The service must preserve the ability to bootstrap or maintain staff privileges outside normal end-user workflows. |
| NFR-OPS-005 | The service must preserve operational control over backups, reporting processes, reminder queueing, and seasonal maintenance tasks. |
| NFR-OPS-006 | The service must preserve testability in local and non-production environments. |
| NFR-OPS-007 | The service must preserve release discipline that validates behavior in a test environment before production promotion. |
| NFR-OPS-008 | The service must keep true secrets in protected secret stores rather than in committed source files. |
| NFR-OPS-009 | The service must record all staff actions that modify data in an operational audit log. |
| NFR-OPS-010 | The service must record logs for export workflows involving personal contact information. |
| NFR-OPS-011 | Export files containing personal contact information must be password protected. |

## Maintainability and architectural sustainability requirements

| ID | Requirement |
| --- | --- |
| NFR-MNT-001 | The rebuild must preserve or improve the separation between customer capabilities, staff capabilities, shared business concepts, and privileged operations. |
| NFR-MNT-002 | Shared business concepts such as customer, registration, child, check-in, appointment, and public operating parameters must remain centrally defined or clearly traceable. |
| NFR-MNT-003 | The rebuild must preserve clear alignment between runtime operating controls and the workflows they affect. |
| NFR-MNT-004 | The rebuild must make lifecycle state transitions explicit and testable, especially around draft, submitted, changed, cancelled, checked-in, and reported states. |
| NFR-MNT-005 | The rebuild must make support-critical edge cases explicit, especially duplicate check-ins, failed communication delivery, failed lookups, and appointment-change exceptions. |
| NFR-MNT-006 | The rebuild must reduce drift between operating controls, visible behavior, and authorized capabilities. |
| NFR-MNT-007 | The rebuild must preserve documentation that clearly distinguishes business requirements, functional behavior, and non-functional constraints. |

## Seasonal-operating-model requirements

| ID | Requirement |
| --- | --- |
| NFR-SEAS-001 | The service must support an annual seasonal operating model driven by configurable program-year values rather than one-off event data. |
| NFR-SEAS-002 | The service must preserve or intentionally replace the scheduling model that depends on configurable shop days and time rules. |
| NFR-SEAS-003 | The service must support seasonally scoped reporting and recurring support processes without requiring code changes for normal annual operation. |
| NFR-SEAS-004 | At the end of each program year, the service must support backup and purge of customer, registration, and check-in data while retaining seasonal statistics and reporting outputs. |
| NFR-SEAS-005 | End-of-year backups must include both database content and stored files. |
