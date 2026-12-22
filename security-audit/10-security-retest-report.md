# Security retest report

Retest date: 23 December 2026  
Environment: Firestore emulator, local unit tests, Functions compile, frontend build  
Production: not attacked and not modified

A finding is marked fixed only after the remediated control was tested or, for undeployed Functions, after source review plus compile. Production remains unverified.

## Independent rules retest

Command: `npx firebase-tools emulators:exec --only firestore --project bayfin2027 "npx vitest run --config vitest.rules.config.ts"`

Result: 2 files, 16 tests, all passed.

Covered scenarios:

| Scenario | Result |
|---|---|
| Unauthenticated reads/writes | Denied |
| Product head reads unassigned product | Denied |
| Product head reads salary register | Denied |
| Viewer financial writes | Denied |
| Self role / productIds / companyAccess change | Denied |
| Forged expense line amount or shared total | Denied |
| Product head writes assigned share line | Allowed |
| Finance and product head scoped creates | Allowed |
| Product head updates own revenue, expense, and line | Allowed |
| Weak product-head expense write | Denied |
| Allocation amount mismatch | Denied |
| Shared allocation sum mismatch | Denied |
| Infrastructure line amount mismatch | Denied |
| Client summary or audit writes | Denied |
| Disabled profile | Denied |

## Regression

| Suite | Result |
|---|---|
| `npm test` | 56 passed |
| `npm --prefix functions run build` | passed |
| `npm run build` | passed |
| `npm run lint` | completed with existing React warnings; no new security lint errors |

## Source retest of Function authz

- `openReportingMonth` rejects callers who are not admin or hr_finance.
- `beforeAccountSignedIn` refuses unverified first-time provision.
- `recomputePeriodCallable` still requires admin or hr_finance.
- Functions TypeScript compile succeeded.

These Functions were not invoked in production.

## Not retested on production

- Live Firestore rules
- Live Storage rules
- Live identity blocking
- App Check
- MFA
- Email verification mail flow
- Historical line sanitize

## Retest conclusion

Confirmed High issues that were code-fixable in this repository are closed in source and the emulator retest passed. BayIQ is not production-ready until the pending deploy and operator actions in `11-production-readiness-checklist.md` are completed.

## Continuation retest — 23 December 2026

Environment: local unit tests, Firestore and Storage emulators, Functions compile, frontend build. Production was not attacked and not modified.

| Suite | Result |
|---|---|
| `npm test` | 61 passed |
| `npm run test:rules` | 21 passed |
| `npm --prefix functions run build` | passed |
| `npm --prefix functions audit` | 0 vulnerabilities |
| `npm audit` | 0 vulnerabilities |
| `npm run build` | passed |
| Historical sanitizer emulator rehearsal | dry-run 3 updates; apply succeeded; second dry-run 0 updates |
| Deploy guard | missing project refused; explicit project/target stayed verify-only |

New emulator cases included unverified reads, `percentBps` write denial, company-access viewer denial of named shares, Storage deny-all, role matrix isolation, and audit-log tamper denial.

Not production-verified: live rules, Storage, Functions, App Check, MFA, email mail flow, CSP headers, historical production documents, and role tests against production users.

## Residual High/Medium retest — 23 December 2026

Environment: local unit tests, Firestore and Storage emulators, Functions compile, frontend build. Production was not attacked and not modified.

| Suite | Result |
|---|---|
| `npm test` | 61 passed after viewer named-share expectations were updated |
| `npm run test:rules` | 21 passed; assigned viewers are now denied named `employee_cost_lines` |
| `npm --prefix functions run build` | passed |
| `npm run build` | passed |
| Predeploy guard | missing project refused; missing approval refused; local approval variable accepted hosting without deploying |

Viewer named-share reads now fail in the emulator. Product Head assigned-share reads still succeed. Production remains unverified.
