# Admin data freshness

Use this table to determine when a [staff screen](ARCHITECTURE_OVERVIEW.md) should change. Check the trigger for that screen before diagnosing a stale value.

| Feature | Data | Refresh behavior |
| --- | --- | --- |
| Operational flags | Remote Config `santashop_public_parameters` | Activated settings, real-time listener, and visible-tab fetch fallback |
| Schedule and capacity editor | `dateTimeSlots` | Load on entry and year change. Reload after saving, deleting or generating slots, or with Refresh results. |
| Staff pre-registration | Open slots | Load on entry and refresh after a booking or a rejected stale selection |
| Staff Change Date/Time | Enabled slots | Read when the dialog opens |
| Generate Slots | Job status | Check every five seconds while the job is active and the editor stays on the same year |
| Reports | Aggregates and report slots | Reload together on entry, year change, or Refresh report |
| Staff | `staff` | Reload on entry, refresh, and successful mutation |
| Scan risk | Summaries, attempts, and check-in | Reload on entry or refresh; preserve expanded list size |
| Search | Registration index | Query on entry or refresh with the same criteria |
| Registration and check-in lookups | Individual records | Fetch once per action |
| Owner operation | Job status | Check every five seconds while active. Use Refresh operation status to recover. |

## Request lifetimes

`AdminReadRepository` uses the shared `FireRepoLite` service. Each subscription
makes one server request. `ScheduleStore` uses the same result for the table
and duplicate-time checks. Changing years clears the previous rows. Appointment
pickers share pending requests and fetch fresh data when reopened. Staff screens
do not poll for slot changes.

A failed owner status request resumes with the same job ID. Refreshing status
does not start another operation.

Operational flags come from `PUBLIC_PARAMETERS_SOURCE` signals. See
[Remote Config](../remote-config.md).

## Interpret report and slot counts

Report refresh reads stored aggregates. It does not run aggregation. Slot
counts allow overbooking. Scheduled reconciliation updates the counters. Operators manually adjust the schedule during
high demand. Duplicate check-ins are rejected by the server.

New registration and user aggregates include their calculation times. Reports
label each data source separately and show unavailable times or calculations
for older documents. Check-in totals retain their existing `lastUpdated` time.
See [analytics and reporting](../analytics-and-reporting.md) for population,
snapshot, export, and legacy-data definitions.

`AppStateService.allowChangeRegistration` controls customer appointment changes.
Staff edit the setting in admin. Server authorization applies to each write.

## Verify refresh behavior

Unit tests cover deferred reads, completion, errors, retries, shared requests,
year selection, and listener teardown. Emulator browser tests cover navigation,
refresh, disconnected reads, concurrent check-in, lost responses, appointment
changes, and owner-status recovery. Playwright uses mobile Chromium plus a bounded desktop Chromium smoke project
and one worker; concurrency cases create isolated contexts within a test.
These checks do not prove external email delivery or production behavior.
