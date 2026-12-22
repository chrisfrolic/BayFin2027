# Cloud Functions release

## Purpose

Publish Auth blocking, callable authorization, audit, recompute, and month-open Functions.

## Prerequisites

- `npm --prefix functions run build` passed.
- Explicit approval to deploy Functions.
- App Check enforcement remains off unless separately approved.

## Required permissions

- Cloud Functions Admin and the existing Functions service account. Do not change IAM in this release unless separately approved.

## Exact commands

```bash
node scripts/assert-deploy-target.mjs --project bayfin2027 --only functions
npm --prefix functions run build
```

Authorized release, after approval:

```bash
npx firebase-tools deploy --only functions --project bayfin2027
```

The Functions predeploy hook refuses the release unless the project is `bayfin2027` and `BAYIQ_DEPLOY_APPROVED=bayfin2027`. Leave `BAYIQ_ENFORCE_APP_CHECK` unset until enforcement is separately approved.

## Expected results

- `openReportingMonth` and `recomputePeriodCallable` require verified admin or HR/Finance.
- First-time `@targetbay.com` provision requires a verified email.
- `completeViewerProvision` creates a viewer profile only after verification.
- Callables consume App Check tokens. Enforcement stays off until `BAYIQ_ENFORCE_APP_CHECK=true` is approved.

## Failure scenarios

- Identity blocking deploy failure can lock sign-in. Stop and roll back Functions.
- Node engine mismatch: Functions are configured for Node 22.

## Rollback procedure

Redeploy the previous Functions revision. See `11-rollback-plan.md`.

## Verification steps

- Sign in with a verified test user.
- Confirm a product head cannot open a reporting month.
- Confirm an unverified user cannot complete viewer provision.
- Do not invoke destructive production data changes during verification.
