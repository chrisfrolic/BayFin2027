# Storage rules release

## Purpose

Publish deny-all Storage rules. Production previously had no active Storage rules.

## Prerequisites

- Storage emulator test passed.
- Explicit approval to deploy Storage rules.

## Required permissions

- Firebase Rules Admin or equivalent on `bayfin2027`.

## Exact commands

```bash
node scripts/assert-deploy-target.mjs --project bayfin2027 --only storage
```

Authorized release, after approval:

```bash
npx firebase-tools deploy --only storage --project bayfin2027
```

The Storage predeploy hook refuses the release unless the project is `bayfin2027` and `BAYIQ_DEPLOY_APPROVED=bayfin2027`.

## Expected results

- All Storage reads and writes are denied.
- The SPA continues to function because business files are not stored in Storage.

## Failure scenarios

- If a future feature needs Storage, write least-privilege rules first. Do not leave the bucket open.

## Rollback procedure

Restore the previous Storage ruleset from release history. If none existed, keep deny-all rather than reverting to an open bucket.

## Verification steps

- Attempt an unauthenticated upload and download against the production bucket after release.
- Record the denial. Do not upload real company files during the test.
