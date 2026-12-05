# Sahand CRM-03B — Scoped customer visibility

## What changes

- Customer directory now supports `ALL`, `OWN`, and `ASSIGNED` view scopes.
- `OWN` is filtered by `CustomerCrmAssignment.ownerUserId`.
- `ASSIGNED` is filtered by `CustomerCrmShare.userId`.
- `DEPARTMENT` is intentionally not interpreted for CRM yet; it fails closed.
- Active/inactive counters and search results are restricted to the same readable customer scope.
- Optional directory filters: all accessible, my customers, shared with me, and (global users only) unassigned customers.
- Customer profile and edit routes check record scope on the server. An inaccessible customer ID returns 404 to avoid confirming its existence.
- The update permission is intersected with the view permission; a write grant cannot widen the customer's readable scope.
- A user creating a customer under an `OWN` effective scope is assigned as its owner in the same transaction. Global `ALL` creation remains unassigned for later allocation.
- The ERP Shell shows the customer directory for users with any supported `sales.customer.view` scope, not only `ALL`.
- No Prisma schema or migration changes are included.

## Install (Windows PowerShell 5.1)

Extract this ZIP to a folder such as:

`C:\Users\<user>\Desktop\Sahand-CRM-03B`

Open PowerShell in the Sahand ERP project root and run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$HOME\Desktop\Sahand-CRM-03B\Install-CRM03B.ps1" -ProjectRoot (Get-Location).Path
```

The installer checks SHA-256 hashes against the exact source snapshot used to build this package. If any target file has changed since that snapshot, it stops before writing any file. It backs up all eight target files to the Windows temporary folder before replacing them and restores the backups if copying fails.

## Validate locally

```powershell
npx tsc --noEmit
```

```powershell
npx eslint 'modules/sales/customer-directory-policy.ts' 'modules/sales/customer-directory-service.ts' 'modules/sales/customer-profile-service.ts' 'app/(erp)/sales/customers/page.tsx' 'app/(erp)/sales/customers/[id]/assignment/page.tsx' 'components/layout/erp-shell.tsx'
```

```powershell
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs
```

Cross-module regression command:

```powershell
node --experimental-strip-types --test tests/customer-directory.test.cjs tests/customer-profile.test.cjs tests/customer-assignment.test.cjs tests/erp-shell-navigation.test.cjs tests/crm-catalog.test.cjs tests/crm-order-integration.test.cjs tests/crm-server-client.test.cjs tests/sales-order-workspace-ui.test.cjs tests/sales-production-intake.test.cjs tests/sales-production-release.test.cjs tests/sales-schedule-notification.test.cjs
```

## Important behavior

- Existing customers with no `CustomerCrmAssignment` row remain unassigned. They are still visible to users with `ALL`; users with `OWN` or `ASSIGNED` do not gain access to them automatically.
- Assignment management itself remains separately gated by global `sales.customer.view` and global `sales.customer.assign`.
- Order and quotation history retain their existing independent global permission checks; this change does not reinterpret their scopes.
- No migration, `prisma db push`, `migrate deploy`, or seed command is required for CRM-03B.
