# Firestore rules release

## Purpose

Publish the working-tree Firestore rules after approval. These rules enforce email verification, product isolation, salary-register limits, and share-line field restrictions.

## Prerequisites

- `03` checklist complete.
- Rules tests passed on the emulator: `npm run test:rules`.
- Explicit approval to deploy Firestore rules.

## Required permissions

- Firebase Rules Admin or equivalent on `bayfin2027`.

## Exact commands

Verification only:

```bash
node scripts/assert-deploy-target.mjs --project bayfin2027 --only firestore:rules
```

Authorized release, after approval:

```bash
npx firebase-tools deploy --only firestore:rules --project bayfin2027
```

`npm run deploy -- --project bayfin2027` is refused because a combined release is not allowed. Verify with `npm run deploy:firestore`. An authorized release is `npm run deploy:firestore:release` after `BAYIQ_DEPLOY_APPROVED=bayfin2027` and `BAYIQ_BACKUP_CONFIRMED=bayfin2027`. `firebase.json` also runs `scripts/firebase-predeploy-guard.mjs`. Set those variables only after explicit operator approval. Do not set them in a development shell.

## Expected results

- Firebase reports a successful rules release.
- Unauthenticated reads remain denied.
- Unverified accounts cannot read financial or employee collections.

## Failure scenarios

- Rules compile error: do not force a weaker file.
- 1000-expression errors on authorized updates: stop and repair rules; do not relax authorization.

## Rollback procedure

Redeploy the previously released ruleset from Firebase console release history. See `11-rollback-plan.md`.

## Verification steps

- Use dedicated test users for admin, HR/Finance, product head, and viewer.
- Confirm a product head cannot read another product's revenue or employee shares.
- Confirm `percentBps` is absent from newly written employee share lines.
- Do not mark this production-verified until those live checks are recorded.
