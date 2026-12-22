# Hosting security headers

## Purpose

Release the SPA only after backend controls, and keep CSP enforcement from breaking production while a stricter policy is tested in report-only mode.

## Prerequisites

- Firestore, Storage, and Functions releases completed or explicitly deferred.
- `npm run build` passed.
- Explicit approval to deploy Hosting.

## Required permissions

- Firebase Hosting Admin on `bayfin2027`.

## Exact commands

```bash
node scripts/assert-deploy-target.mjs --project bayfin2027 --only hosting
npm run build
```

Authorized release, after approval:

```bash
npx firebase-tools deploy --only hosting --project bayfin2027
```

The Hosting predeploy hook refuses the release unless the project is `bayfin2027` and `BAYIQ_DEPLOY_APPROVED=bayfin2027`. Production hosting also requires `VITE_FIREBASE_APPCHECK_SITE_KEY`; the SPA fails closed without it.

## Expected results

Current enforcing CSP keeps:

- `script-src` without `unsafe-inline`
- `style-src` and `style-src-elem` without `unsafe-inline`
- `style-src-attr 'unsafe-inline'` for Recharts style attributes
- `object-src 'none'`
- `base-uri 'self'`
- `frame-ancestors 'none'`
- `upgrade-insecure-requests`

`Content-Security-Policy-Report-Only` tests a stricter policy that removes `style-src-attr 'unsafe-inline'` and keeps `style-src 'self'`.

## Failure scenarios

- Enforcing the report-only policy now would break Recharts style attributes.
- Do not add `unsafe-inline` to `script-src` or use `*` to silence violations.
- Do not deploy Hosting before an App Check site key exists.

## Rollback procedure

Redeploy the previous Hosting release.

## Verification steps

- Fetch `https://bayfin2027.web.app` and record response headers.
- Exercise login, Google redirect, dashboard charts, and reports.
- Collect report-only violations before any CSP enforcement change.
- Do not enforce the stricter CSP without approval.
