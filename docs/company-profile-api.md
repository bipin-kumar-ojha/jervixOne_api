# Company Profile and Office Locations API

All protected routes use the existing Bearer token and derive the organization from the authenticated user.

## Profile

- `GET /api/v1/org/me`
- `PATCH /api/v1/org/me`
- `PATCH /api/v1/org/me/legal`
- `PATCH /api/v1/org/me/branding`
- `POST|DELETE /api/v1/org/me/logo`
- `POST|DELETE /api/v1/org/me/cover-image`
- `GET /api/v1/org/profile/meta`

General profile example:

```json
{"name":"Jervix Technologies","displayName":"Jervix","industry":"Software & Technology","companySize":"51-200","foundedYear":2021,"businessEmail":"hello@jervix.com","website":"https://www.jervix.com"}
```

Legal example:

```json
{"registrationNumber":"U72900KA2021PTC148291","gstNumber":"29AACCJ1234F1Z5","panNumber":"AACCJ1234F","legalStructure":"Private Limited Company"}
```

Logo and cover requests use multipart field `file`.

## Locations

- `GET|POST /api/v1/org/locations`
- `GET|PATCH|DELETE /api/v1/org/locations/:id`
- `PATCH /api/v1/org/locations/:id/status`
- `PATCH /api/v1/org/locations/:id/head-office`

```json
{"name":"Bengaluru Head Office","code":"BLR-HQ","addressLine1":"4th Floor, Orion Business Park","city":"Bengaluru","state":"Karnataka","postalCode":"560038","country":"India","timezone":"Asia/Kolkata","isHeadOffice":true,"status":"active"}
```

Run the idempotent deployment migration:

```bash
npm run db:seed-company-profile-permissions
npm run db:create-indexes
```
