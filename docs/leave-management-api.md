# Leave Management Phase 1

All endpoints require authentication and derive the tenant from the logged-in user. Seed permissions, create indexes, then initialize each organization:

```sh
npm run db:seed-leave-permissions
npm run db:create-indexes
```

Call `POST /api/v1/leave-management/setup` as a user with `leave.setup`. Setup is idempotent and creates CL, SL, EL, LWP, default settings, one default policy, and current-year balances for active employees.

## Employee and approval APIs

- `POST /api/v1/leaves`
- `GET /api/v1/leaves/my`
- `GET /api/v1/leaves/balances/my`
- `GET /api/v1/leaves/:id`
- `PATCH /api/v1/leaves/:id/withdraw`
- `GET /api/v1/leaves/pending-approvals`
- `PATCH /api/v1/leaves/:id/approve`
- `PATCH /api/v1/leaves/:id/reject`
- `PATCH /api/v1/leaves/:id/cancel`
- `GET /api/v1/leaves/team-calendar`

## Administration APIs

- `/api/v1/leave-types`
- `/api/v1/leave-policies`
- `/api/v1/leave-balances`
- `/api/v1/leave-settings`
- `/api/v1/leave-reports/{summary,requests,balances}`

Approval converts reserved pending balance to used balance and creates tenant-scoped system attendance records. Cancellation reverses used balance and removes only attendance records linked to that leave request. These operations require MongoDB transaction support (replica set or sharded deployment).

The repository currently has no Notification or Document module. Leave notification calls therefore use a no-op adapter ready for the future provider; attachment URL/file identifiers are stored, but file ownership validation must be wired when a tenant-scoped Document model exists.
