# BayIQ security architecture overview

Assessment date: 23 December 2026  
Application: BayIQ (repository BayFin2027)  
Firebase project: `bayfin2027`  
Production hosting: `https://bayfin2027.web.app`

This document maps the application before and after remediation. It does not claim the live production deployment already matches the working tree.

## System shape

BayIQ is a React 19 + Vite 8 single-page application. The browser talks directly to Firebase Authentication, Cloud Firestore, and Cloud Functions. There is no separate application server. Firestore Security Rules are the primary authorization boundary. Frontend route guards and hidden buttons are usability controls only.

```
Browser SPA
  ├─ Firebase Auth (email/password, Google)
  ├─ Cloud Firestore (business data + rules)
  ├─ Cloud Functions v2 (asia-south1; identity blocking in us-east1)
  └─ Firebase Hosting (static assets + security headers)
```

Local `npm run dev` can target emulators or the live project depending on gitignored env files. During this assessment, local development env files pointed at production (`VITE_USE_EMULATORS=false`). That is an operational risk, not a code default.

## Roles

| Role | Typical access |
|---|---|
| `admin` | Full company data, user administration, settings, deletes |
| `hr_finance` | Company financials, employees, salaries, infrastructure; no user-role administration |
| `product_head` (legacy `product_manager`) | Assigned `productIds` only; product-scoped revenue, expenses, and allocated shares |
| `viewer` | Read-only on assigned products or company dashboards when `companyAccess` is true |

Authorization inputs stored on `users/{uid}`: `role`, `productIds`, `companyAccess`, `disabled`. Users may update their own display fields. They cannot change role, product assignment, company access, email, createdAt, or disabled.

## Data stores

| Collection | Sensitivity | Read boundary |
|---|---|---|
| `users` | Identity and RBAC | Self, or admin |
| `products` | Product catalog | Company access, or assigned product get |
| `revenue` | Product revenue | Product or company readers |
| `expenses` | Parent bills and allocations | Company, or product head who owns every allocated product |
| `expense_lines` | Per-product expense share | Assigned product readers |
| `expense_audit` | Expense change trail | Admin/HR, or product head who owns all listed products |
| `employees`, `employee_allocations`, `common_employee_costs` | Salary register | Admin and HR/Finance only |
| `employee_cost_lines` | Per-product salary share | Assigned product readers |
| `infrastructure_costs` | Company infrastructure bills | Admin/HR; product heads may read bills they fully own |
| `infrastructure_lines` | Per-product infrastructure share | Assigned product readers |
| `financial_summaries` | Calculated month totals | Company summary requires company access; product summary requires product read |
| `audit_logs` | Security and data-change log | Admin read; client writes denied |
| `settings/app` | Company settings and closed period | Signed-in read; admin write |
| `auth_rate_limits` | Failed-login counters | No client access (catch-all deny) |

Money is stored as integer minor units. Product-readable line documents must carry only that product's share.

## Trust boundaries

1. **Browser** — untrusted. Any authenticated user can craft Firestore writes.
2. **Firestore rules** — trusted authorization and field validation.
3. **Cloud Functions** — trusted for summaries, recurring generation, month open, identity blocking, and audit writes.
4. **Firebase Auth** — identity. Custom claims are not used; role lives in Firestore.

## Sensitive data

- Revenue, expenses, infrastructure costs, contribution, and monthly reports
- Employee names, emails, salaries, allocations, and team costs
- Role and product assignment
- Authentication events

Firebase web API keys in client env files are public project identifiers. They are not treated as secrets. Service-account private keys were not found in tracked source.

## Deployment notes

`package.json` deploy currently publishes hosting only. Rules, Storage rules, and Functions must be deployed separately. Production was not modified during this assessment.
