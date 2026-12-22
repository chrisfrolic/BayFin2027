# Rollback plan

## Purpose

Restore the last known production release if a security deploy breaks authorization or sign-in.

## Prerequisites

- Record current Hosting, rules, and Functions release IDs before any approved deploy.
- Keep the previous rules files available.

## Required permissions

- The same deploy permissions used for the failed release.

## Exact commands

Restore the previously recorded release from the Firebase console. Do not run `firebase deploy --only firestore:rules` from the current working tree during rollback: that republishes the new rules instead of the previous production ruleset.

Hosting rollback:

```bash
npx firebase-tools hosting:clone SOURCE_SITE_ID:SOURCE_VERSION bayfin2027:live --project bayfin2027
```

Rules, Storage, and Functions rollback: use the release IDs recorded before the failed deploy. The predeploy guard still requires `BAYIQ_DEPLOY_APPROVED=bayfin2027` and refuses emulator shells.

## Expected results

- Users can sign in.
- Authorization returns to the last recorded production posture.
- No extra data rewrite occurs during rollback.

## Failure scenarios

- Rolling Hosting back without rolling rules back can leave the SPA and API mismatched.
- Do not roll Storage back to an open bucket.

## Rollback procedure

1. Stop further deploys.
2. Restore Functions if sign-in or callables fail.
3. Restore Firestore and Storage rules if authorization fails.
4. Restore Hosting if the SPA or headers fail.
5. Re-run post-deployment validation.

## Verification steps

- Confirm the restored release IDs.
- Repeat the role smoke tests.
- Document the incident and the residual risk.
