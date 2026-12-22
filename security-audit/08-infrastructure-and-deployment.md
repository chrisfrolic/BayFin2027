# Infrastructure and deployment security

## Hosting

`firebase.json` sets:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` disabling camera, microphone, geolocation
- `Cross-Origin-Opener-Policy: same-origin-allow-popups`
- HSTS with includeSubDomains
- CSP with `object-src 'none'` and `frame-ancestors 'none'`

Enforcing CSP no longer allows `style-src-elem 'unsafe-inline'`. Recharts still needs `style-src-attr 'unsafe-inline'`. Unauthenticated requests to protected SPA routes return the login shell; Firestore remains the data boundary.

Production header checks during discovery used HTTPS hosting. This assessment did not redeploy hosting.

## Functions

Runtime: Node 22, region `asia-south1`, `maxInstances: 10`. Identity blocking runs in the Auth blocking pipeline. Source now restricts month-open and requires verified email before auto-provision. Those Functions are not live until deployed.

## Firestore and Storage deploy

Rules live in `firestore.rules` and `storage.rules`. Production Storage had no active rules during discovery. Local Storage rules deny all access.

The npm `deploy` script builds the SPA and publishes hosting only. A hosting-only release will not publish rule or Function fixes.

## Environments

| Environment | Observed state |
|---|---|
| Emulator | Used for rules tests; project `bayfin2027` |
| Local Vite | Gitignored env files pointed at production during assessment |
| Production | Live hosting, Auth, Firestore, Functions; not modified |

`.env`, `.env.development`, and `.env.production` are gitignored. `.env.example` defaults `VITE_USE_EMULATORS=true`.

## Secrets

Tracked source and `git grep` found no service-account JSON, private keys, or committed `.env` files. Client Firebase config is public by design. Secret values are omitted from this report.

## IAM and service accounts

Live IAM bindings were not re-enumerated in this phase. Functions use the default Admin SDK credentials in Google Cloud. Least privilege for those service accounts should be confirmed in the Firebase/Google Cloud console before production sign-off.

## Dependencies

- Frontend `npm audit`: 0 vulnerabilities
- Functions `npm audit`: 8 moderate `uuid` findings via `firebase-admin` 13.x
- Forced `firebase-admin` 14 upgrade was not applied

## Tooling

Local emulator runs used `firebase-tools` 15.40.0 on Java 21. firebase-tools 16 will require Java 25.

## Backups and monitoring

Backup schedules, log sinks, and alerting were not fully verified from source. Admin users can read `audit_logs`. Suspicious-activity alerting still needs an operator-owned Cloud Monitoring review.

## Production vs source

Do not assume production matches this working tree. Rule, Function, and Storage drift is finding BQ-H-09.

## Continuation — 23 December 2026

- Local `.env.development` now uses emulators. Production `.env.production` still builds against `bayfin2027` with emulators disabled.
- Vite development refuses to start unless `VITE_USE_EMULATORS=true`.
- `npm run deploy` now runs the project/target guard and does not publish.
- Separate verify-only commands exist for rules, Storage, Functions, and Hosting.
- CSP report-only header was added in source. Production hosting headers were not redeployed.
- Functions `uuid` override removed the moderate advisory without upgrading `firebase-admin` to 14.
- App Check enforcement, MFA enforcement, and production migration remain operator actions.

No production deploy was performed.
