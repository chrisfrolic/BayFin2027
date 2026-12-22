# Remediation report

No production deploy was performed. All code changes are in the working tree.

## High issues fixed in source

1. **BQ-H-01** Product-readable lines now store and require the share amount in `totalAmountMinor`. Recompute sanitizes mismatched historical lines after Functions deploy.
2. **BQ-H-02** Product-head expense and infrastructure writes use stricter validators.
3. **BQ-H-03** Product-head infrastructure lines must match the parent allocation slice.
4. **BQ-H-04** `openReportingMonth` requires admin or HR/Finance.
5. **BQ-H-05** First-time domain provision requires a verified email.
6. **BQ-H-06** Allocation slices must sum to the parent total.
7. **BQ-H-07** Rules were slimmed so authorized product-head updates no longer hit the 1000-expression cap.

## Medium issue partially fixed

**BQ-M-02** `recordFailedLogin` hashes the email, throttles repeats, and stops writing the raw email to audit logs.

## Other source changes

- Client writers check assigned-product permission before financial saves.
- Product-head infrastructure UI can maintain assigned bills without exposing company parent bills the user does not own.
- Reports no longer request the company summary for non-company users who have product `all` selected.
- `.env.example` warns against pointing local development at production.
- Rules tests now cover forged totals, weak writes, allocation mismatches, viewer writes, role escalation, and authorized product-head updates.

## Not changed

- Financial calculation formulas
- Module inventory
- Production Firebase project
- Gitignored local env files
- `percentBps` on employee share lines
- App Check enforcement
- `firebase-admin` major version

## Compatibility notes

- Product-head infrastructure writes are allowed only for bills whose products the head fully owns. Company-wide bills remain admin/HR.
- Existing production line documents with shared `totalAmountMinor` remain readable until sanitize/recompute runs after deploy. New writes cannot recreate that leak once rules are deployed.
- First-time `@targetbay.com` users must verify email before a viewer profile is created.
- Non-finance users can no longer open a reporting month through the callable.

## Tests after remediation

| Suite | Result |
|---|---|
| Unit tests | 56 passed |
| Rules tests | 16 passed |
| Functions `tsc` | passed |
| Frontend `tsc` + Vite build | passed |
| Frontend `npm audit` | 0 vulnerabilities |

## Deploy order when authorized

1. Deploy Firestore rules.
2. Deploy Storage rules.
3. Deploy Functions.
4. Run period recompute so historical line totals are sanitized.
5. Deploy hosting.
6. Point local development env files at emulators.
7. Re-test production with dedicated non-admin accounts, without using real employee sessions.

## Continuation remediation — 23 December 2026

No production deploy was performed.

Additional source fixes:

- Removed `percentBps` from product-readable employee shares and product UIs.
- Restricted named employee-share reads to assigned products.
- Required verified email in rules, SPA, client API helpers, and privileged callables.
- Added verification and TOTP MFA screens using Firebase Auth APIs.
- Prepared App Check consume/enforcement switches without enabling production enforcement.
- Added CSP report-only testing and `upgrade-insecure-requests`.
- Overrode Functions `uuid` to 11.1.1.
- Added emulator-only historical sanitizer with dry-run, apply, and idempotent recheck.
- Pointed local development at emulators and replaced hosting-only deploy with guarded commands.
- Added `/settings` admin router guard and `/security` enrollment page.
- Audit logs now store changed field names.

Preserved: financial formulas, parent bill totals, HR/Finance salary visibility, and previously completed High remediations.

## Residual High/Medium source pass — 23 December 2026

No production deploy was performed. No production data was read or written. App Check and MFA enforcement were not enabled.

Additional source fixes:

- Viewers can no longer read named employee shares. Product Heads keep assigned named shares. Product totals remain readable.
- First-party inline styles were replaced with CSS classes. Enforcing CSP no longer allows `style-src-elem 'unsafe-inline'`. Recharts still needs `style-src-attr 'unsafe-inline'`.
- `firebase.json` predeploy hooks refuse CLI deploys unless `BAYIQ_DEPLOY_APPROVED=bayfin2027`.
- Production SPA runtime fails closed without `VITE_FIREBASE_APPCHECK_SITE_KEY`.
- Privileged and failed-login callables call `assertAppCheck`. Enforcement remains off unless `BAYIQ_ENFORCE_APP_CHECK=true`.
- Rollback instructions now restore console release history instead of republishing the working-tree ruleset.

Remaining production blockers: authorized deploy, historical production sanitize, App Check site key and enforcement, MFA confirmation/enforcement, and live verification.
