# Employee payroll-status migration

1. Back up the database and restore it into staging.
2. Run `npm run db:audit-employee-migration` and save its JSON output securely.
3. Manually resolve every duplicate organization/email and organization/employee-code conflict. The script never deletes records.
4. Preserve the reported legacy `salary` and `salaryStructure` values until a separate payroll migration creates and verifies `EmployeeSalaryStructure` records.
5. Run the audit again. With no conflicts, it initializes payroll status fields to `false`, `not_assigned`, and `null`.
6. Run `npm run db:create-indexes`, deploy the application, and verify employee-to-user links.

The updated Mongoose schema no longer exposes legacy salary fields, but the migration intentionally leaves their raw MongoDB values intact. Google Sheets currently stores plaintext temporary credentials; replace this legacy integration with a secure invitation or reset-password flow.
