# Public controls in Remote Config

The client Remote Config template is the only deployed source for public controls.
The `santashop_public_parameters` JSON parameter contains the complete `PublicParameters`
object: registration and staff switches, maintenance and weather flags, messages,
and the bilingual global alert. Keep it unconditional. Do not put it in an
experiment or personalization rule. These controls also gate backend operations.

The customer and admin applications retain `PUBLIC_PARAMETERS_SOURCE` and the
existing `AppStateService` observables. Ordinary records, schedules, email
templates, and runtime environment settings remain in their existing stores.

[Loading failures](#loading-and-faults) · [Edit controls](#owner-editing) · [Release order](#migration-and-release-order) · [Identities](#identities-and-capacity) · [Emulator checks](#emulator-tests)

## Loading and faults

- Each app starts with validated activated settings, or the settings bundled in
  its release. It fetches on startup and registers one real-time listener.
- Published changes are activated immediately. Reconnection, visibility, and
  focus events request a refresh with a 60-second minimum fetch interval.
- While a tab is visible, a 60-second watchdog also requests a refresh. This
  covers a real-time stream that stays open but stops delivering updates. The
  watchdog uses the same single-flight and retry backoff rules as other reads.
  Hidden tabs pause the watchdog.
- Failed or malformed updates retain the last valid object. Retry delays are
  10, 30, 60, and then 300 seconds. Hidden tabs pause application retry timers.
- A failed real-time stream keeps a visible-tab fetch fallback until a real-time
  callback confirms recovery. A successful ordinary fetch alone cannot prove
  that the stream recovered.
- `RemoteConfigPublicParametersSource.status$` reports defaults/remote/local
  source, refresh state, last accepted update time, and the last error.
- Configuration fetches are not included in service-worker data caches.

Backend mutation checks use the **same client template** through an IAM-private
`publicParametersGateway` function. They do not use the separate server-template
feature or a persistent configuration copy. Mutation guards await one validated
gateway response, including on the first cold request. They accept only a `fresh`
response and reject stale, malformed, or unavailable settings with `unavailable`.
A ten-second total deadline covers authentication, transport, and response parsing.
They never fall back to build defaults or a previously open consumer cache.
Informational consumers still return cached settings and start a background gateway
request after ten seconds. Those reads retain defaults or the last valid settings
on failure and use the retry backoff above.

The gateway permits up to two instances with concurrency 80 each. Each instance
has an in-memory cache and waits for one refresh when its settings are at least
ten seconds old. Concurrent requests on that instance share the refresh. This avoids stacking two stale cache
windows. Caller ID tokens use the verified canonical Cloud Run URI as audience.
Only the configured reader and existing signup runtime service accounts receive
Run Invoker on the gateway. Signup keeps its existing Auth-capable runtime; the
configuration reader does not gain Auth administration.
Client startup and watchdog fetches use the Remote Config client fetch endpoint.
The 60 template reads per minute release gate measures the gateway's server-side
management API reads. It is separate from those client fetches.

The controls are not part of a Firestore transaction. Mutation handlers resolve
settings only after checking completed receipts and existing completed-operation
no-ops. A request-local lazy promise shares one result across transaction retries.
An unavailable settings service therefore cannot block an already-completed replay.
Existing operation predicates remain unchanged. The gateway can return a validated
snapshot cached for up to ten seconds; already-admitted work can finish after a
switch changes. A stale response after a failed refresh cannot authorize a new
mutation. Informational background refresh still depends on instance CPU time.

New public account creation checks `createAccountEnabled`, maintenance, and weather
controls before writing any provisioning records or creating an Auth user. Existing
authenticated signup recovery remains available. Closing appointment registration
alone does not close account creation; the two switches remain independent. The
same signup predicate runs in local emulators, test, and production. Functions
configuration aliases `dev`, `development`, and `qa` select the test project;
`production` selects production. There is no separate deployed development project.
Signup uses the same awaited mutation read as draft-child edits, appointment
selection, submission, appointment changes, cancellation, and new waiting-list
campaign admission. Read-only campaign previews keep their cached behavior;
starting a campaign performs its own authoritative check. Existing campaign-resume
policy is unchanged. Emulator mutation reads require a complete, existing
`_testConfig/publicParameters` fixture and reject missing or malformed fixtures.
Verify backend convergence after closing controls; the gateway's ten-second cache
and already-admitted work mean publication is not an instantaneous global write lock.

## Owner editing

Owners open **App settings** from the admin landing page. The screen is available
during maintenance and exposes all fields with an explicit Publish action.
Unsaved edits survive validation, network, and version-conflict errors.

`readPublicParametersSettings` returns `{ settings, etag, version }`.
`publishPublicParametersSettings` accepts `{ settings, expectedEtag }`. Both
callables enforce owner claims before accessing configuration. Publishing
validates the full schema, checks the ETag, preserves unrelated parameters and
groups, and never forces an overwrite. Audit logs record the actor, changed
fields, and published version. If publication has an uncertain result, reload
the current version before retrying.

## Migration and release order

Prepare migration candidates outside the repository. Record project ID, source
update time, source template version, expected ETag, and candidate hash. Archive
reviewed candidates and publication evidence in the project vault. They are
historical records, not release defaults. If a legacy document lacks
`globalAlert`, represent its old behavior with a disabled empty alert. Preserve
the target's operating settings and obtain approval for any change.

1. Re-read each project's current Firestore document and Remote Config template
   before its release. Check that the candidate still matches the intended
   operating settings and has no conditional override. Never replace an already
   migrated Remote Config parameter with legacy Firestore data.
2. Provision the reader and publisher identities described below. Enable the
   Remote Config and Remote Config Realtime APIs. Resolve the quota gate.
3. Validate and publish the reviewed candidate using its source ETag. Stop on an
   ETag conflict and rebuild the candidate from current data. Preserve unrelated
   template content. Do not use a wildcard ETag or force an overwrite.
4. Generate release defaults from the **published** template. The script rejects
   a snapshot for the wrong project and a candidate without a published version.
5. Deploy Functions through the existing GitHub Actions release workflow. It
   checks quota and identities, deploys only the private gateway, reads its
   canonical URI from the Cloud Functions API, and verifies its runtime identity,
   instance limit, concurrency, and private IAM policy. It then writes that URI
   into the consumer environment and deploys all Functions and rules. Deploy
   both apps after backend success. Production remains an explicit release.
6. Test the owner editor and real-time delivery in the deployed test project.
   Record the published version, actual client delivery time, backend behavior,
   retry recovery, and rollback result. A ten-second healthy-client target is
   an acceptance measurement, not a platform SLA.

No code reads `parameters/public` after migration. Its preexisting document is
left untouched. Older app versions still read it and cannot receive new settings.
Require those clients to upgrade. Do not delete the document as part of release.
Rolling back application code requires a separate review of the old client's
settings source; rolling back a Remote Config version alone does not fix that.

Read-only and local preparation commands (Node.js and existing workspace dependencies):

```sh
node scripts/remote-config.cjs fetch --project santas-workshop-test --output test.snapshot.json
node scripts/remote-config.cjs prepare --project santas-workshop-test --document test.firestore.json --snapshot test.snapshot.json --output test.template.json
node scripts/verify-public-parameters.cjs test.template.json
node scripts/remote-config.cjs release-defaults --project santas-workshop-test
pnpm run remote-config:readiness:test
```

Use the explicit production project ID for production artifacts. Authentication
uses Application Default Credentials, `REMOTE_CONFIG_SERVICE_ACCOUNT` in CI, or
an ephemeral `REMOTE_CONFIG_ACCESS_TOKEN`. Never save tokens in artifacts or pass
them as command-line arguments. Release workflows fetch and validate the current
template before compiling matching fallback defaults; they do not publish it.

## Identities and capacity

The gateway, registration mutation functions, waiting-list consumers, and owner read callable use
`remote-config-reader@PROJECT_ID.iam.gserviceaccount.com`. Grant that account:

- Project `roles/cloudconfig.viewer`, `roles/datastore.user`, and
  `roles/logging.logWriter`.
- Bucket `roles/storage.objectUser` on the project's QR bucket. The release
  readiness check requires read/write access to registration objects.
  The readiness gate requires an unconditional binding because it does not
  evaluate IAM conditions. A narrower grant restricted to `registrations/`
  requires separate permission evidence and a reviewed gate update.

The `newAccount` callable retains `SANTASHOP_FUNCTIONS_SERVICE_ACCOUNT`, which must
be configured explicitly in each deployed environment. Grant that existing signup
runtime `roles/run.invoker` on the private gateway service only, alongside the
reader. Do not grant it a new project-wide role or give the reader Auth access.
The deployment declares both gateway invokers. Review and approve that access
change before release; the readiness gate rejects missing or unexpected invokers.

The publish callable uses `remote-config-publisher@PROJECT_ID.iam.gserviceaccount.com`.
Grant it project `roles/cloudconfig.admin` and `roles/logging.logWriter`.
The CI deployment principal needs permission to act as these service accounts;
the release principal also needs template-read and readiness-inspection access.
Do not grant the reader a broad Editor role. Existing shared runtime roles are
not changed for unrelated functions.

Optional `SANTASHOP_REMOTE_CONFIG_READER_SERVICE_ACCOUNT` and
`SANTASHOP_REMOTE_CONFIG_PUBLISHER_SERVICE_ACCOUNT` runtime values override these
identities. Configure matching `TEST_`/`PROD_` inputs in the environment generator
and readiness inspection when using alternatives. Emulator exports omit these
identity overrides.

CI discovers `SANTASHOP_REMOTE_CONFIG_GATEWAY_URL` from the deployed function.
Do not guess the Cloud Run host or substitute another project's endpoint.
After consumer deployment, `remote-config-readiness.cjs --project PROJECT_ID
--consumers` verifies all consumers are active with that exact URI and their expected
identities, including the existing signup runtime for `newAccount`. The gate also checks the actual Cloud Run revision and rejects
disabled IAM checks, so a private policy alone is insufficient evidence.

If phase one succeeds but phase two fails, the private gateway can remain
deployed. Rerun the same CI release for the same reviewed commit after resolving
the reported problem. The release script revalidates the gateway and overwrites
only generated environment inputs. Do not remove it or bypass checks to retry.

The readiness gate requires at least **60 template reads/minute** through
`firebaseremoteconfig.googleapis.com/read_requests`. Inspect the current project
allocation before release. The private gateway supplies consumer reads. Existing consumer capacity
remains 50 instances. Normal gateway polling uses at most six reads/minute per
instance, or twelve across two healthy instances. The release budget reserves
24 for four overlapping gateway instances during replacement and 36 for cold
starts, owner tools, and operations.
The gate requires at least 60 and verifies the deployed gateway architecture.

An instance limit is not an absolute quota guarantee during replacement or
failure. Cold-start churn and operator activity can exceed this estimate. Check
actual request rates, errors, and settings convergence under load and replacement
before release. The browser fetch quota is separate. The gateway is a new
configuration dependency. Informational consumers retain validated settings or
release defaults when it is unavailable; new mutation admission fails closed.

The readiness script checks their direct project bindings, QR bucket permission, published
settings, template-read quota, and the deployed private gateway. Its `--preflight`
option checks only quota and identities so CI can bootstrap the gateway. A
preflight pass is not release readiness. It reports each missing prerequisite and
blocks a Functions release. This is a deployment check, not a runtime customer
gate. IAM inheritance and load behavior still require release review.

## Emulator tests

Remote Config has no emulator. Local providers call the emulator-only
`testReadPublicParameters` callable. It reads `_testConfig/publicParameters`.
The owner editor reads/publishes the same local fixture with a Firestore update
time used as its conflict token. The backend requires both Functions emulator
mode and `FIRESTORE_EMULATOR_HOST`. Seed helpers merge complete nested defaults.
No client Firestore rule is opened for these fixtures. Local cleanup includes
the fixture collection. Emulator results do not establish deployed real-time
delivery or production IAM correctness.
