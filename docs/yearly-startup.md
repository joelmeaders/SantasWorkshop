# Yearly startup

Separate configuration from the owner-only reset. Validate the full workflow in TEST first. A passing rehearsal does not authorize production changes.

**Before any reset**, check [production data restrictions](../AGENTS.md#testing-and-validation) and [backup and restore evidence](release-readiness.md#backup-and-restore-evidence). Never alter or delete existing production data in November or December (America/Denver). At other times require explicit authorization for the specific change.

## 1. Configure and validate the new year

Set `LOCAL_SANTASHOP_PROGRAM_YEAR`, `TEST_SANTASHOP_PROGRAM_YEAR`, and
`PROD_SANTASHOP_PROGRAM_YEAR` in the
root environment configuration. Update shop days and the time offset when the
calendar requires it. The app/admin configuration and Functions runtime
read the same year source; schedule dates are generated in the owner UI.

Run the configuration generators, dependency updates, scoped tests, and
production builds before deployment:

```powershell
pnpm run config:functions:test
pnpm run config:admin:test
pnpm --filter @santashop/functions lint
pnpm --filter @santashop/functions test:unit
pnpm --filter @santashop/functions build
pnpm --filter @santashop/admin lint
pnpm --filter @santashop/admin test
pnpm run ci:admin:build:prod
```

Deploy Functions before the owner UI so every visible action has a live
server-authoritative endpoint.

## 2. Run the owner workflow

Yearly resets and check-in statistics rebuilds are available January 1 through
October 15, inclusive, in America/Denver. Schedule creation and editing remain
available throughout the year, with the existing owner and administrator permissions.

Before confirming, review what the reset removes.

The reset deletes all nonstaff Auth users, including disabled customers;
customer/registration/check-in/queue collections; registration QR images; and
old `dateTimeSlots`. It retains staff and owner accounts, parameters, stats,
email templates, private exports, and owner audit/job records.

In **Admin > Owner Operations**:

1. Create and download a marketing email export. The reset refuses to preview
   unless a successful private export from the last seven days still exists.
2. Preview the yearly reset. Verify the Auth, Firestore, schedule, and queue
   counts. Registration QR images are deleted during reset without a count.
3. Reauthenticate and enter the exact project/year confirmation phrase.
4. Start the reset. It starts a new full Firestore export and polls it through
   resumable private tasks. No deletion starts if that export fails.
5. Watch the recorded stages and counts to completion. Retrying the task skips
   purge stages already recorded as complete.

Reset memory use does not grow with the complete customer or QR inventory.
Auth enumeration and deletion use pages of 250 users. Staff checks fetch only
document existence for that page. The marketing-export prerequisite reads at
most 100 projected records per page. Firestore recursive deletion reads document
names in bounded SDK queries, with one collection processed at a time. Storage
deletion reads pages of 250 object names under `registrations/` and awaits groups
of 10 deletes before proceeding. It does not load QR contents or metadata.
The preview and worker each have 512 MiB of memory and concurrency 1.

Auth batch failures and Storage errors fail the operation. A retry resumes
unfinished stages. QR completion is recorded only after deletion succeeds.

After reset completion, use **Schedule & Capacity Editor** as an owner to
generate and validate the new year's schedules. Ordinary administrators may
continue editing schedules but cannot initialize them.

## 3. Archive and deploy

The reset result displays the exact `gs://` Firestore backup location. After
authenticating the Google Cloud CLI, copy it to an existing local archive
directory:

```powershell
gcloud components update
gcloud auth login

pnpm --filter @santashop/functions owner:archive-backup -- `
  --project santas-workshop-193b5 `
  --confirm-project santas-workshop-193b5 `
  --backup gs://santashop-backups/yearly-reset/<program-year>/operation-id `
  --destination Z:\DSCS
```

Cloud Firestore exports do not restore Auth passwords or deleted QR objects.
Verify owner operations and generated schedules in TEST before [promoting the applications](release-readiness.md#exact-sha-release-evidence-and-owner-approval).
