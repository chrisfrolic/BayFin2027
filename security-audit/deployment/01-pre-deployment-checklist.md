# Pre-deployment checklist

## Purpose

Confirm BayIQ can be released without mixing environments, skipping backend controls, or deploying from an ambiguous Firebase target.

## Prerequisites

- Working tree reviewed. Production has not been modified by this assessment.
- Operator approval for each production target.
- Local `.env.development` uses `VITE_USE_EMULATORS=true`.
- `.env.production` is used only for production hosting builds.
- No production secrets in Git.

## Required permissions

- Firebase project viewer for verification.
- Separate deploy roles only after approval: Firestore rules, Storage rules, Cloud Functions, Hosting.

## Exact commands

```bash
node scripts/assert-deploy-target.mjs --project bayfin2027 --only firestore:rules
node scripts/assert-deploy-target.mjs --project bayfin2027 --only storage
node scripts/assert-deploy-target.mjs --project bayfin2027 --only functions
node scripts/assert-deploy-target.mjs --project bayfin2027 --only hosting
npm test
npm run test:rules
npm --prefix functions run build
npm run build
```

## Expected results

- Guard scripts print `Mode: verify only (no deploy)`.
- Unit tests, rules tests, Functions compile, and frontend build pass.
- `npm run deploy` refuses to publish hosting by default.

## Failure scenarios

- Missing `--project` or `--only`: deploy refused.
- `.firebaserc` default differs from `--project`: deploy refused.
- `VITE_USE_EMULATORS=true` in a shell that also requests `--execute`: deploy refused.
- Test failure: stop. Do not weaken rules.

## Rollback procedure

No production change occurs in this checklist. If a later release fails, follow `11-rollback-plan.md`.

## Verification steps

- Confirm CLI project is not assumed safe: `npx firebase-tools use` may still show `bayfin2027`.
- Confirm gitignored env files are not committed.
- Confirm production deploy commands are not run without approval.
