# Production deployment record

Date: 23 December 2026  
Project: `bayfin2027`  
Operator authorization received: yes  
Deployment executed: no  
Production financial records read or migrated: no  
Historical sanitization: skipped by operator instruction  
Production-security-ready: no

## Decision

**STOPPED before deploy.**

Mandatory preflight failed. No Firestore rules, Storage rules, Functions, or Hosting release was started. Safeguards were not bypassed. Security rules were not weakened.

## Preflight results

| Check | Result | Evidence |
|---|---|---|
| Project targeting | Pass | Firebase MCP active project `bayfin2027`. `.firebaserc` default `bayfin2027`. Hosting site `bayfin2027` / `https://bayfin2027.web.app`. |
| Git commit matches tested source | **Fail** | HEAD is `22b5d52b56b71fe4bb35c70477cdc29e1603bda7` (`Limit reporting months from December 2026...`). The tested security source is uncommitted: 35 modified files plus untracked Functions, rules tests, scripts, MFA pages, and `security-audit/`. |
| App Check production site key | **Fail** | `.env.production` has no `VITE_FIREBASE_APPCHECK_SITE_KEY`. Process env also has none. Production SPA runtime fails closed without this key. |
| Firestore backup | **Fail** | `projects/bayfin2027/databases/(default)` in `asia-south1`. Backup list empty. Backup schedule list empty. Point-in-time recovery disabled. Delete protection disabled. Version retention `3600s`. |
| Rollback readiness | **Fail** | Live Hosting last release `2026-12-23 00:53:16`. No Hosting version ID was recorded in this workspace. Current production Firestore rules still allow `percentBps` and do not require `email_verified`. Storage has no active rules. A documented restore of those current releases cannot be executed from recorded IDs. |
| Historical sanitization | Skipped | Operator instructed skip. No production financial documents were read, updated, deleted, or migrated. |

## Current production posture observed without financial reads

- Hosting responds `200` at `https://bayfin2027.web.app`.
- Live CSP still includes `style-src 'self' 'unsafe-inline'` and `img-src ... https:`.
- Live Firestore rules still describe `percentBps` on `employee_cost_lines`.
- Live `hasProfile()` does not require a verified email.
- Storage rules: none active.
- Deployed Functions include month-open triggers, `recomputePeriodCallable`, `recordFailedLogin`, `recordLogout`, `beforeAccountCreated`, and `beforeAccountSignedIn`. `completeViewerProvision` is not in the live list.
- App Check enforcement was not inspected as enabled and was not changed.
- MFA enforcement was not changed.

## Deployment IDs

None. No release was created by this authorization attempt.

## Tests run in this attempt

No new production role tests were run. Deploy was stopped at preflight.

Previous local evidence remains emulator/source only and is not production verification.

## Remaining risks

- Production still runs the previous rules, Functions, Hosting headers, and Storage posture.
- Historical `percentBps` and shared `totalAmountMinor` remain an acknowledged outstanding risk because sanitization was skipped.
- App Check site key is missing, so a Hosting release of the current SPA would fail closed.
- No Firestore backup or PITR is available for restore.
- Five-role production validation, financial isolation, employee privacy, and dashboard checks were not started.
- MFA, IAM, monitoring, and alerting remain unverified.

## Required before a later deploy attempt

1. Commit or otherwise freeze the tested source so the Git commit matches what will be released.
2. Issue and configure `VITE_FIREBASE_APPCHECK_SITE_KEY` in the production build env. Do not enable enforcement yet unless separately approved.
3. Create a Firestore backup or export, and record Hosting, rules, Storage, and Functions release IDs.
4. Re-run this preflight. Deploy only if backup, App Check, and Git checks pass.
5. Keep historical sanitization skipped unless a later instruction authorizes it.
