# Firebase project verification

## Purpose

Identify the live Firebase project and prove each command targets the intended environment.

## Prerequisites

- `.firebaserc` present.
- Operator knows the production project ID: `bayfin2027`.
- Hosting URL observed previously: `https://bayfin2027.web.app`.

## Required permissions

- Permission to read local Firebase config.
- No production write permission is required for this check.

## Exact commands

```bash
npx firebase-tools use
node scripts/assert-deploy-target.mjs --project bayfin2027 --only hosting
```

Inspect env **keys only**:

- Local development must show `VITE_USE_EMULATORS=true`.
- Production build env must show `VITE_FIREBASE_PROJECT_ID=bayfin2027` and `VITE_USE_EMULATORS=false`.

## Expected results

- Documented production project is `bayfin2027`.
- Guard accepts only that project ID.
- Local Vite refuses to start against production because development now requires emulators.

## Failure scenarios

- CLI default project is treated as unsafe until `--project` is explicit.
- Development env pointing at production with emulators disabled is a High finding.

## Rollback procedure

This step is read-only.

## Verification steps

- Record the project ID used by every later release command.
- Do not use production credentials for emulator tests.
