# Runtime call boundaries

Trace each request through handlers, writes, triggers and continuations. For each retry, identify what stops it. Verify deployed triggers separately. Exported endpoints
and their resource/security options are defined in
[`src/index.ts`](../santashop-functions/src/index.ts).

[Check-in](#check-in-timing-report) · [Mutations](#customer-mutations-and-configuration) · [Email](#email-queue-never-recreate-a-triggering-document) · [Waiting list](#waiting-list-campaign-boundaries) · [Review matching](#registration-review-incremental-overnight-matching) · [Owner worker](#owner-worker-bounded-backup-continuation-resumable-purge) · [Verify changes](#review-and-validation)

## Check-in timing report

The Admin Check-In Stats page automatically reads `checkInTiming` for the current program year. The
administrator-only, App Check-protected handler reads at most 10,001 projected
check-in documents to enforce a 10,000-record cap, then loads the minimum fields
for candidate appointments in batches. It returns only summary counts and
scheduled-day timing; it does not write, trigger another function, or backfill.
It uses the current saved booking rather than a booking-time snapshot. The
annual reset removes the source records, so this comparison is current-season
only and is not part of archived check-in totals.

## Customer mutations and configuration

App callables pass through `FunctionsWrapper` to authenticated backend handlers.
Draft-child edits share the narrow
[`mutateDraftChildren`](../santashop-functions/src/fn/mutateDraftChildren.ts)
transaction protocol. Save/delete authenticate and validate their own input;
registration and mutation receipt are read before writes, and the receipt is
created atomically with the update. A successful replay is returned before
current draft/feature checks. Appointment selection, submission, cancellation,
and check-in retain their own transaction and authorization rules.

Cancellation returns a successful receipt before reading current feature policy
or cancellation metadata. Customer cancellation and reschedule actions retain
one ID and the original payload while their result is uncertain. A changed
selection or identity session starts a new intent. Recovery reads the latest
registration state and does not hide a newer submitted ticket based on an old
cancellation success. No automatic callable retry loop is added.
Identity and page lifetime are checked after dialogs and immediately before
dispatch. Cancellation also checks the identity after resolving registration
state, before invoking the callable.
Cancellation retains the original submitted-ticket timestamp with its mutation
ID. A successful retry acknowledges only that ticket before navigation, even
when the next Firestore Lite read is delayed. A newer submitted ticket remains
visible, and identity changes clear this pending acknowledgement intent.

New public signup checks account-creation, maintenance, and weather controls before
any account or provisioning writes. Authenticated recovery of an existing signup
remains available when new signup is closed; it cannot create a new Auth identity.
Signup requires one client mutation ID for the accepted profile. Before Auth
creation, a transaction saves the profile and private provisioning intent under
a stable UID derived from that ID. The intent retains consent timestamps, code,
and QR path without passwords. Auth creation uses that UID. A duplicate email
never authorizes recovery; the resume branch of newAccount requires the verified
caller UID. Registration loading attempts that branch once per identity session
when the registration is missing or QR setup is incomplete.

Setup has three attempts and a thirty-minute age budget. A crashed invocation
reserves two minutes against the callable's sixty-second limit. Matching attempt
tokens protect final status writes and lease release. QR uploads use create-only
preconditions and ownership metadata; retries reuse the same object. A lost final
acknowledgement is reconciled from the completion receipt. Recovery preserves
existing profile, children, and booking fields. No account or QR deletion occurs
on setup failure. Exhausted, changed, and older incomplete accounts without a
saved intent remain support cases. Private intents sit below user records and
follow annual recursive user cleanup. Deploy the matching signup client before
accepting requests that require its ID. No new callable, background repair job,
or collection scan is added.

The [signup ownership model](../santashop-functions/src/fn/SignupOwnership.model/SignupOwnership.tla)
checks reservation, finalization, and failure cleanup across three attempts.
The emulator suite suspends an earlier worker until a successor holds the lease
and checks that neither a late finalization nor failure cleanup changes that lease.

Email changes require a fresh authenticated token, an operation ID, and the
expected current email. The backend stores the intent and a short invocation
lease under `users/{uid}/emailChanges` before changing Auth. The final batch
updates the user and any existing registration/search records together with
the completion receipt. A failed batch leaves a retryable intent; a lost batch
acknowledgement is resolved by reading Auth and that receipt. No rollback to an
old token email occurs. Completed older operation IDs cannot replace a newer
intent. An interrupted invocation reserves its intent for two minutes; retain
the callable's 60-second limit when changing this lease. Recovery remains an
authenticated customer action, with no background continuation or account scan.
An Admin email change can invalidate the Firebase client token. The client keeps
the server recovery details before reloading, handles token invalidation, and
signs in at the requested address with the entered password. It verifies the
original UID before offering the same-operation retry. Recovery does not store
the password and does not replace the original callable error with a reload or
recovery-login error.
After verification, non-secret recovery context restores the customer shell and
opens the profile email editor from either email-change flow. The target is
restored with an empty password. A genuine sign-out or different UID clears this
context and still removes the customer outlet and private form values.
Deploy the matching client request contract with the backend and refresh older
clients before retrying. Browser rules do not grant access to the private intent
subcollection. Annual recursive user deletion also removes its receipts.

On-site submissions require a client mutation ID. The staff-scoped receipt,
registration, check-in, and annual totals commit in one transaction. Exact retries
return the original coupon count. Changed payloads with the same ID are rejected.
The admin form retains the original submission after an uncertain result and
prevents concurrent clicks. Deploy the admin client and backend together; older
clients without an ID must refresh before submitting.

Deployed registration mutation guards await fresh validated public settings through
the private `publicParametersGateway`, with a ten-second total read deadline. They
reject unavailable or stale settings rather than using build defaults. Successful
receipt replays and existing completed-operation no-ops precede the settings read;
one request-local promise retains the admitted settings across transaction retries.
Informational reads retain their background-refresh cache. Reader and publisher
identities remain separate. Local emulator settings are fixtures, not a second
deployed source of truth. See [Remote Config](remote-config.md) for caching and
fail-closed behavior.

## Email queue: never recreate a triggering document

Completion, appointment changes, cancellation, reminders, and staff actions can
create `tmp_registrationemails` records. The `sendNewRegistrationEmails`
**create** trigger invokes
[`sendRegistrationEmail`](../santashop-functions/src/fn/sendRegistrationEmail.ts).
Its status/receipt writes must update existing queue records only. Replacing an
update with `set(..., {merge: true})` can recreate a deleted document and invoke
the create trigger again. Preserve duplicate/provider-acceptance checks and
retry semantics; a cloud redelivery need not correspond to a new source edge.

Email create events carry their original ID and time. Events expire after thirty
minutes, before dependency reads. Preparation uses at most three attempts and a
150-second lease, longer than the 120-second function timeout. Definite transient
pre-send failures return the existing job to queued state and throw so the
platform retries the same create event. Permanent failures stop as failed jobs.
The provider-send transition checks the preparation attempt in a transaction;
an old invocation cannot send after a newer attempt takes over.

Staff can recover one known failed or expired email through the resend
form. Recovery atomically reserves one child queue ID on the original record.
It cannot recover that child again, recreate a deleted child, resend accepted
mail, or bypass contact/appointment checks. Uncertain delivery requires explicit
acknowledgement. This adds no sweeper or task continuation. Ordinary manual
resend admission remains the separate scope of issue #212. Recovery compares
the original delivery request with the current request in the transaction and
cannot replace a newer queued or sent message. Staff may resolve a known queue
ID without a customer ID or active registration search index; this requires
staff permission, and ordinary customers must still specify their own UID.
Reserving a recovery child also makes its original queue record superseded in
the same transaction, fencing any still-preparing original invocation. A send
that already started still requires explicit uncertainty acknowledgement.
The original can still record a provider acceptance after acknowledged recovery
was reserved. The recovery reservation keeps its customer ID even when the
original job used the legacy registration-ID document key.
Recovery applies the sender's full stale-payload rules, including first name and
QR path, before reserving its one child. The thirty-minute policy is a finite
recovery budget, not a measured bulk-mail delivery SLA.

Confirmation delivery retains the legacy `reminderEmail*` status fields.
Event reminders use separate `eventReminder*` fields. Owner preview and queue
admission share the same candidate query. A transaction reserves the reminder
before creating its queue record. Existing queue records with the event-reminder
template also reserve that allowance. Legacy status flags alone cannot establish
which template was sent; they do not exclude a first event reminder. This change
does not clear old flags or launch a campaign. If historical queue evidence was
deleted, the old flags cannot reconstruct that delivery history.

SES payload clients use one transport attempt, a five-second connection timeout,
a twenty-second request timeout, and a twenty-five-second abort budget. A lost
response or stale sending claim requires review rather than automatic resend.
Known acceptance still permits status repair without sending again. These limits
apply to registration, password-reset, and template-test payloads.

The sender's emulator suite can record queue states and mocked provider calls.
Set `SANTASHOP_EMAIL_TRACE_FILE` to a new file outside the checkout, then run
`sendRegistrationEmail.integration.spec.ts` with Auth, Firestore, and Storage
emulators. Run the [replay script](../santashop-functions/src/fn/RegistrationEmail.model/crosscheck/replay.mjs)
with Node.js and the resulting file on a shell with PDD Kit on the path. TLC
must reach every recorded observation in order through the model's transitions.
The replay allows internal steps between observations and requires the recorded
recovery calls to match their model actions. It checks deliberately incorrect
traces with a second provider call and with premature recovery. The Functions
proof job runs the model checks. Recording and replay are separate emulator
checks.

Both deployed environments ordinarily use SES. The independent email-sending
control must permit delivery, and emulator delivery remains disabled by default.
Do not remove these controls when simplifying the queue implementation. See
[configuration and email control](SECRETS_AND_CONFIGURATION.md#remote-email-sending-control).

## Waiting-list campaign boundaries

The authenticated membership callable updates only the customer's registration
and its mutation receipt. Booking and completion clear membership in their own
transactions. These flag writes do not create email queue records.

Owner launch/resume callables enqueue `waitingListEmailWorker`. The worker reads
up to 50 active memberships before its frozen cutoff, writes separate campaign
delivery receipts, and calls SES directly. It never creates
`tmp_registrationemails` documents. A continuation advances a saved cursor or
checkpoints the remaining batch within a 420-second work budget. An empty page
completes the campaign; disabled/unavailable permission or an error pauses it.
Terminal delivery receipts, including uncertain outcomes, are not resent.
Retries retain the cutoff and templates. Queue retry limits alone do not bound
new continuations; the fixed cutoff and advancing cursor do.

Annual reset recursively removes campaign customer records. See
[waiting-list operations](waiting-list.md) for controls, private task IAM,
leases, receipt semantics, and emulator-only simulated delivery.

## Registration Review: incremental overnight matching

The registration write trigger marks only changes to current-season submitted
online rosters or comparison fields. Drafts and unrelated updates such as
appointment counters do not enqueue work. It writes only private dirty
markers, never source registration records, so it cannot trigger itself.

At 2 a.m. Denver time, the job first stages a bounded page sequence for the
season's one-time backfill. A persistent checkpoint prevents scanning those
registrations again. It then processes queued work in bounded transactions (up
to 1,000 steps or a five-minute processing budget), leaving any remainder for
the next run. A saved roster revision marks completed analysis; unchanged
rosters remain available as possible matches without being reprocessed.

On nights with pending work, one projected current-season read builds an
in-memory lookup. Only queued revisions initiate comparisons. Neither names
nor other identity fields are copied to a persistent matching index, and no
key or secret setup is required. The stored completion marker is the source
document revision. The worker checks case IDs only for actual matches and
verifies new pairs against live records before saving. A cursor resumes
partially processed candidate pages. Existing cases and staff history are
never overwritten by the job. The review queue reads saved results; staff
actions use live eligibility checks.
The automatic source does not infer a verified email from a registration or
include the separate on-site-only collection.

## Owner worker: bounded backup continuation, resumable purge

The worker claims an owner operation in a transaction. If the original enqueue
response is lost, the caller can cancel only a still-queued operation. A late
task for a cancelled launch cannot start work. An ordinary worker failure
releases its lock. Before a yearly reset retries, it must reclaim a vacant lock
or already own it. A different reset's lock blocks the attempt.

[`ownerOperationWorker`](../santashop-functions/src/fn/ownerOperationWorker.ts)
can enqueue itself every 30 seconds while a yearly-reset backup is pending.
The backup wait has a one-hour budget from the original operation `createdAt`,
including queue delay. Preserve deadline checks before and after the backup
request and before enqueueing or starting deletion. An external export may
finish after the deadline; that does not authorize a late purge.

Persist `purgeStartedAt` before deletion. A retry of an already-started partial
purge must resume without restarting backup polling or applying the backup
wait budget to the purge. Terminal redelivery may retry lock cleanup but must
not restart destructive work. Release a lock transactionally only when its
`operationId` matches the operation being completed.

The [reset model](../santashop-functions/src/fn/YearlyReset.model/YearlyReset.tla)
assumes serial dispatch and abstracts deletion into one step. TLC checks
[safety properties](../santashop-functions/src/fn/YearlyReset.model/YearlyResetSpec.tla)
for up to three operations, with arbitrary retries and deadline crossings.
Keep the [worker tests](../santashop-functions/test/unit/fn/ownerOperationWorker-cycle.spec.ts)
and [transaction tests](../santashop-functions/test/integration/ownerOperationWorker.integration.spec.ts)
in sync with that protocol.

Auth deletion waits 1.1 seconds before each batch request, including the first.
Quota errors retry the same batch up to five total attempts, with exponential
delays. These retries stay inside the current task and retain its lock. Other
errors and exhausted retries use the existing task failure path. Record success
counts only after a batch returns, and never mark Auth complete after a partial
failure. This follows the [Firebase batch deletion limit](https://firebase.google.com/docs/auth/limits#account_creation_and_deletion_limits).

The task retry limit does not bound a chain of newly enqueued tasks. The backup
budget is an operational policy, not a measured backup SLA or a strict dispatch
count limit. Before deploying over an older worker revision, inspect active
resets that may lack the purge marker; code cleanup does not authorize changing
those records or performing an annual reset.

## Review and validation

Trace the actual operation: local helper calls, callable/HTTP targets, task
queues, and Firestore create/update/delete events. A merge-set can create;
imports and reads alone are not runtime call edges. Document a new continuation's
stop condition and preserve the production-data restrictions in `AGENTS.md`.

Run focused boundary tests, then the affected emulator journeys. In particular:

- [Worker continuation tests](../santashop-functions/test/unit/fn/ownerOperationWorker-cycle.spec.ts)
  cover deadlines, terminal redelivery, purge resumption, and lock ownership.
- [Email sender tests](../santashop-functions/test/unit/fn/sendRegistrationEmail.spec.ts)
  cover delivery and queue behavior; keep update-only/deleted-record regressions.
- [Draft mutation tests](../santashop-functions/test/unit/fn/registrationDraftMutations.spec.ts)
  cover validation, replay, and child updates.

These tests protect selected runtime contracts. They do not replace review of
new paths, external callers, deployed triggers, IAM, or live schedules. The
retired whole-source hash and generated graph checks are not release gates.
