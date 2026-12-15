# Attendance Phase 1 migration

Back up the attendance collection and run this first in a staging environment:

```sh
npm run db:migrate-attendance-phase1
```

The script first reports duplicate `(organizationId, employeeId, attendanceDate)` groups and exits without changing data if any exist. Resolve reported duplicates manually, rerun the migration, then run `npm run db:create-indexes`.

The migration copies `checkoutAt`/`checkoutNote` into `checkOutAt`/`checkOutNote`, converts `source: web` to `source: portal` plus `channel: web`, and initializes Phase 1 fields. It intentionally retains the legacy fields. Remove them only in a later, separately reviewed migration after all deployments use the new names.
