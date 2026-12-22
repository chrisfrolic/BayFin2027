# BayIQ security assessment

Assessment date: 23 December 2026  
Scope: working tree of BayFin2027, Firestore emulator tests, dependency audit, hosting header review, and source review of Auth, Functions, and the SPA.  
Out of scope: attacking production, using real user accounts, destructive tests, and deploying changes.

## Executive summary

BayIQ already had authenticated Firestore access, role documents, and deny-by-default catch-all rules. That was not sufficient. Product-readable allocation lines exposed shared-bill totals, product-head writes were weakly validated in the working tree, infrastructure line amounts were not bound to parent allocations, a callable month-open function lacked role checks in source, and unverified `@targetbay.com` sign-in could auto-provision a viewer profile.

No Critical unrestricted Firestore access or unauthenticated data read was confirmed. Confirmed High issues were remediated in source and retested on the Firestore emulator. Production still runs the previously deployed rules and functions until an authorized deploy.

| Metric | Count |
|---|---|
| Total findings | 22 |
| Critical | 0 |
| High | 9 |
| Medium | 7 |
| Low | 3 |
| Informational | 3 |
| Fixed in source and retested | 8 |
| Pending production deploy or operator action | 9 |
| Residual / accepted pending product decision | 5 |
| Manual verification still required | Production live rules, Functions, Storage, App Check, MFA, email-verification UX |

**Overall readiness:** the working tree is substantially hardened and the emulator security tests pass. BayIQ is **not production-security-ready** until Firestore rules, Storage rules, and Functions are deployed together, local env files stop pointing at production, and the residual Medium items are accepted or closed.

Automated scans alone are not evidence of security. Authorization was tested with role-separated emulator identities and forged document writes.

## Method

1. Mapped SPA, Auth, Firestore, Functions, Hosting, and Storage.
2. Reviewed rules, client writers, and Functions without changing code.
3. Confirmed suspected issues on the Firestore emulator with non-destructive writes.
4. Remediated confirmed High issues in source.
5. Re-ran unit tests, rules tests, Functions compile, lint, and production build.
6. Re-tested the confirmed High cases independently after remediation.

## What held

- Unauthenticated reads and writes were denied.
- Users could not escalate their own role, productIds, or companyAccess.
- Viewers remained read-only on financial collections.
- Product heads could not read another product's revenue, summaries, salary registers, or unowned infrastructure parents.
- Clients could not write `audit_logs`, `expense_audit`, or `financial_summaries`.
- Disabled profiles were denied.
- Frontend production build emitted no source maps.
- Tracked source contained no service-account private keys.

## What failed before remediation

- Product-readable `expense_lines` / `infrastructure_lines` stored the full shared bill in `totalAmountMinor`.
- Working-tree product-head expense and infrastructure validators were weaker than the finance validators.
- Infrastructure line `amountMinor` was not required to match the parent allocation slice.
- Allocation slices were not required to sum to the parent total.
- `openReportingMonth` in source allowed any active signed-in user.
- First-time `@targetbay.com` sign-in provisioned a viewer without requiring a verified email.
- Product-head revenue and expense updates exceeded the Firestore 1000-expression limit and failed closed, blocking legitimate edits.

## Residual risk

Production remains on the old deployment until rules and functions are published. Historical line documents in production can still contain shared totals until a recompute/sanitize runs after deploy. `percentBps` on employee cost lines still allows share-percentage inference; that field is part of the current product UI and was left as a Medium residual.

See `03-vulnerability-register.md` for the full list.

## Continuation assessment — 23 December 2026

This section records the production-hardening pass. Original findings above are preserved.

Source and emulator work closed the remaining application High/Medium items that could be fixed without production access:

- Product-readable employee share lines no longer store `percentBps`.
- Named employee shares require admin/HR or an assigned Product Head. Viewers see product totals only.
- Firestore `hasProfile()` and the SPA require a verified email.
- Settings is router-guarded for admins.
- Local `.env.development` now uses emulators. Local Vite refuses to start without emulators.
- Deploy scripts verify project and target and do not publish by default.

Still pending operator action, not production-verified:

- Firestore, Storage, Functions, and Hosting deploys
- Production historical line sanitize
- App Check site key and enforcement
- Privileged MFA enforcement
- Independent production role tests

**Readiness:** BayIQ is still **not production-security-ready**. Emulator evidence is not production evidence.
