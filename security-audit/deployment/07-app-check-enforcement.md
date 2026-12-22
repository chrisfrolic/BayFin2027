# App Check enforcement

## Purpose

Prepare App Check for Firestore, Storage, and Callable Functions without enabling production enforcement.

## Prerequisites

- reCAPTCHA v3 site key issued for the production web app.
- Debug tokens created only for local development.
- Legitimate traffic validated with App Check metrics in monitoring mode.

## Required permissions

- Firebase App Check admin.
- No production enforcement without explicit approval.

## Exact commands

Local development, after a site key exists:

```bash
# .env.development only
VITE_FIREBASE_APPCHECK_SITE_KEY=<site-key>
```

The client enables the debug token only when `import.meta.env.DEV` is true.

Callable Functions currently set `consumeAppCheckToken: true` and enforce only when `BAYIQ_ENFORCE_APP_CHECK=true`.

## Expected results

- Client initializes App Check when a site key is present.
- Missing or invalid tokens are rejected only after enforcement is enabled.
- Helper tests confirm the enforcement switch.

## Failure scenarios

- Enforcing App Check before the production client has a site key will break Firestore and Functions traffic.
- Shipping a debug token to production is prohibited.

## Rollback procedure

Disable enforcement in the Firebase console and unset `BAYIQ_ENFORCE_APP_CHECK`. Keep monitoring.

## Verification steps

1. Register the web app and add the site key to the production build env.
2. Release hosting with App Check initialized, enforcement off.
3. Confirm valid traffic appears in App Check metrics.
4. After approval, enforce Firestore, Storage, and Functions.
5. Confirm requests with missing or invalid tokens fail.

This assessment did not enable production enforcement.
