# Final production preflight

Date: 23 December 2026  
Project: `bayfin2027`  
Production modified: no  
Production independently verified: no

This preflight inspected source, deployment artifacts, local guards, and emulator evidence. It did not deploy, migrate production, enable App Check or MFA, or change IAM or Auth settings.

Classification key: **Verified locally**, **Verified in emulator**, **Prepared for production**, **Requires operator approval**, **Requires production verification**.

## Release-readiness decision

**NO-GO.**

BayIQ source remediation is ready for an authorized release sequence. Production is still on the previous rules, Functions, Storage posture, and hosting headers. Historical production lines have not been inspected. App Check, MFA, backups, IAM, and alerting are unverified in production.

## Deployment artifacts 01–12

| Artifact | Finding | Classification |
|---|---|---|
| 01 Pre-deployment checklist | Guard and test commands are verify-only. Default `npm run deploy` no longer publishes hosting. | Verified locally |
| 02 Project verification | `.firebaserc` default is `bayfin2027`. Guard refuses a missing or foreign project. | Verified locally |
| 03 Firestore rules release | Working-tree rules require verified email, product isolation, and share-line field limits. Live rules were not read. | Prepared for production; Requires operator approval; Requires production verification |
| 04 Storage rules release | `storage.rules` denies all access. Emulator denied anonymous and authenticated access. Production Storage was not rechecked. | Verified in emulator; Requires operator approval; Requires production verification |
| 05 Functions release | Callables require verified email where privileged. Month-open remains admin/HR. Live Functions were not invoked. | Verified locally; Requires operator approval; Requires production verification |
| 06 Hosting headers | Source CSP keeps `script-src` and `style-src-elem` without `unsafe-inline`. Recharts still needs `style-src-attr 'unsafe-inline'`. Production headers were not fetched. | Prepared for production; Requires production verification |
| 07 App Check | Production runtime fails closed without a site key. No site key is set. Enforcement is off. | Prepared for production; Requires operator approval |
| 08 MFA | TOTP enrollment and challenge UI exist. Production Identity Platform support was not confirmed. Enforcement is off. | Prepared for production; Requires operator approval |
| 09 Migration plan | Emulator sanitizer is idempotent. Production dry-run was not executed. | Verified in emulator; Requires operator approval |
| 10 Post-deployment validation | Checklist exists. No production role tests were run. | Prepared for production; Requires production verification |
| 11 Rollback | Rollback now restores console release history. It does not republish the current working-tree ruleset. | Prepared for production; Requires operator approval |
| 12 Sign-off | Previous decision remains not ready. | Verified locally |

## Accidental production deploy controls

Verified locally:

- `npm run deploy` runs `scripts/assert-deploy-target.mjs` with no project and exits refused.
- Missing `--project` is refused.
- Project `other` is refused.
- `--project bayfin2027 --only firestore:rules` stays verify-only.
- `.env.development` uses `VITE_USE_EMULATORS=true`.
- `.env.production` uses project `bayfin2027` and emulators disabled.
- Env files are gitignored.

Residual bypass, Requires operator approval:

- Documents 03–06 and 11 still contain raw `npx firebase-tools deploy --only ... --project bayfin2027` commands.
- A bare `firebase deploy` or `npx firebase-tools deploy` would use the CLI default project `bayfin2027`, then fail the `firebase.json` predeploy hook unless `BAYIQ_DEPLOY_APPROVED=bayfin2027`.
- The workspace npm guard never executes a deploy, even with `--execute`. An operator who sets the approval variable can still run the Firebase CLI after approval.

No deploy command was run in this preflight.

## Environment and targeting

| Item | Result | Classification |
|---|---|---|
| Production project ID | `bayfin2027` | Verified locally |
| Local development | Emulators required | Verified locally |
| Production build env | Emulators disabled | Verified locally |
| App Check site key | Not set | Verified locally |
| CLI default project | `bayfin2027`, treated as unsafe without explicit `--project` | Verified locally |

## Deployment order

Prepared order, not executed:

1. Record current Hosting, rules, Storage, and Functions release IDs.
2. Take a Firestore export.
3. Deploy Firestore rules.
4. Deploy Storage rules.
5. Deploy Functions.
6. Run approved production read-only historical dry-run.
7. After a second approval, sanitize historical lines.
8. Deploy Hosting.
9. Run production role and header validation.

Hosting must not go first. Backend controls are the authorization boundary.

## Authentication, MFA, App Check

| Control | Result | Classification |
|---|---|---|
| SPA blocks unverified users | `RequireAuth` requires `emailVerified` | Verified locally |
| Rules require verified email for profile-backed data | `hasProfile()` requires `email_verified` | Verified in emulator |
| Unverified own-profile read | `users/{uid}` read still allows any signed-in user to read their own profile | Verified locally |
| First-time provision | Requires verified `@targetbay.com` email | Verified locally |
| Privileged enrollment | `/security` uses Firebase TOTP APIs | Verified locally |
| MFA challenge | Login handles `auth/multi-factor-auth-required` | Verified locally |
| Identity Platform TOTP | Not confirmed on `bayfin2027` | Requires operator approval; Requires production verification |
| MFA recovery | Admin console unenroll only; no backup codes | Prepared for production |
| Session invalidation | Local `signOut`; disabled profiles trigger client sign-out. Refresh-token revoke on disable/MFA change is not implemented in source. | Verified locally; Requires production verification |
| MFA enforcement | Not enabled | Requires operator approval |
| App Check init | Ready when site key exists; debug token only in Vite development | Verified locally |
| Callable App Check | `consumeAppCheckToken: true`; enforce only if `BAYIQ_ENFORCE_APP_CHECK=true` | Verified locally |
| Firestore/Storage App Check enforcement | Console setting not inspected | Requires operator approval; Requires production verification |

## Operational security

None of the following were verified against the live Google Cloud project. Source contains no backup schedule, log sink, or alert policy.

| Control | Status | Classification |
|---|---|---|
| Firebase IAM bindings | Not enumerated | Requires operator approval; Requires production verification |
| Functions service-account privileges | Default Admin SDK assumed; least privilege unconfirmed | Requires production verification |
| Firestore backup schedule | Not found in repo | Requires operator approval |
| Restore procedure | Export-before-migrate is documented; restore not rehearsed in production | Prepared for production; Requires operator approval |
| Monitoring / security alerting | Not configured in repo | Requires operator approval |
| Audit log retention | `audit_logs` are admin-readable and client-immutable in source rules; retention policy unknown | Requires production verification |
| Incident response | Rollback and validation docs exist; on-call path and contact list are absent | Prepared for production; Requires operator approval |

## Outstanding blockers

1. Production Firestore, Storage, Functions, and Hosting remain undeployed.
2. Historical production line documents remain uninspected.
3. App Check site key and enforcement are pending.
4. Privileged MFA is not verified or enforced.
5. IAM, backups, restore, monitoring, and alerting are unverified.
6. Production Hosting cannot start without an App Check site key.
7. Residual salary inference remains for Product Heads on 100% allocations, single-person products, and Product Heads assigned every product. Viewers no longer read named shares.
8. App Check enforcement, MFA, IAM, backups, and live verification remain operator actions.

## Go / no-go

**NO-GO for production security sign-off.**  
**NO-GO for unattended production release.**

A later **conditional GO** for an authorized, operator-run release is possible only after the approval checklist in `15-production-operator-approval.md` is signed, starting with rules and Storage, then Functions, then the historical dry-run.
