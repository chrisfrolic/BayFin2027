# Database and Firebase security

## Firestore rules posture

Rules version 2. Catch-all `match /{document=**}` denies read and write. Every collection used by the app has an explicit match.

Authorization uses the caller's `users/{uid}` profile. Disabled profiles fail `activeProfile()` / `writerActive()`. Product heads must own the target product. Company records require admin, HR/Finance, or `companyAccess` where the collection allows it.

Client writes cannot create or modify:

- `audit_logs`
- `expense_audit`
- `financial_summaries`
- `auth_rate_limits`

Users cannot change protected profile fields. Admin updates cannot change email or createdAt.

## Confirmed rule repairs

- Product-head detection now requires an active profile.
- Expense and infrastructure line `totalAmountMinor` must equal the line share.
- Product-head line writes must match a parent allocation slice.
- Product-head parent writes use dedicated validators and owned-product checks.
- Allocation slices must sum to the declared total.
- Closed-period checks were rewritten so authorized updates stay under the 1000-expression limit.

## Field validation

Writes validate types, sizes, currency, period, status, and allowed keys. Product-head expense and infrastructure documents cannot use the company expense type. Direct expenses must have one allocation equal to the bill amount.

Rules still cannot express every accounting invariant. Summaries remain server-written. Line amounts are bound to parent slices so a client cannot invent a share that the parent does not contain.

## Storage

`storage.rules` denies all reads and writes. Production had no active Storage rules during discovery. Deploy deny-all Storage rules even though the current UI does not upload business files.

## Integrity and isolation

- Product heads cannot read another product's revenue, summaries, or unowned parent bills.
- Shared parent expenses are readable only when the caller owns every allocated product.
- Product-readable lines expose one product share.
- Salary parents stay with admin and HR/Finance.
- Closed periods block non-admin writes.

Historical production lines may still contain old shared totals until Functions recompute sanitizes them after deploy.

## Tenant model

BayIQ is a single-company application. Isolation is by role and `productIds`, not by multiple customer tenants. Cross-product access is the tenant-equivalent boundary and is enforced in rules.

## Continuation — 23 December 2026

Working-tree rules now also:

- Require `email_verified` before a profile can authorize reads or writes.
- Deny `percentBps` on `employee_cost_lines`.
- Limit named employee-share reads to admin/HR or assigned `productIds`.

Emulator evidence: 21 rules tests passed, including Storage deny-all, unverified-account denial, and the role matrix. Production rules were not deployed or independently verified.
