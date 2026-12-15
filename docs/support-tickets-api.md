# Support Tickets API

All routes require a Bearer access token and are mounted below `/api/v1/support`.

- `GET /meta`
- `GET|POST /incident-options`
- `GET|PATCH|DELETE /incident-options/:id`
- `PATCH /incident-options/:id/status`
- `PATCH /incident-options/reorder`
- `GET|POST /tickets`
- `GET /tickets/summary`
- `GET /tickets/export`
- `GET|PATCH|DELETE /tickets/:id`
- `PATCH /tickets/:id/assign`
- `PATCH /tickets/:id/status`
- `PATCH /tickets/:id/sla`
- `POST /tickets/:id/reopen`
- `GET|POST /tickets/:id/comments`
- `PATCH|DELETE /tickets/:id/comments/:commentId`
- `GET /tickets/:id/activity`
- `POST /tickets/:id/attachments`
- `GET /tickets/:id/attachments/:attachmentId/download`
- `DELETE /tickets/:id/attachments/:attachmentId`

Create an incident option:

```json
{"name":"Laptop hardware issue","code":"laptop-hardware","defaultPriority":"high","slaMinutes":240}
```

Create a ticket (JSON or multipart with `files`):

```json
{"incidentOptionId":"OBJECT_ID","subject":"Laptop screen flickering","description":"The display has flickered since this morning.","device":"Dell Latitude 7440"}
```

Override SLA:

```json
{"dueAt":"2026-07-31T10:00:00.000Z","reason":"Waiting for replacement hardware"}
```

Environment options:

- `SUPPORT_MAX_FILE_SIZE` (default `10485760`)
- `SUPPORT_MAX_FILES` (default `5`)
- `SUPPORT_SLA_JOB_ENABLED` (default enabled)
- `SUPPORT_SLA_JOB_INTERVAL_MS` (default `300000`, minimum `60000`)

Run `npm run db:seed-support-permissions` once per deployment. The seed is idempotent and never removes custom-role permissions.
