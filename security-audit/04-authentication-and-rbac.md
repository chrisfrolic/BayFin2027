# Authentication and RBAC assessment

## Authentication

BayIQ uses Firebase Authentication with email/password and Google. Password hashing, reset, and session issuance are handled by Firebase Auth, not by application code. The SPA does not store passwords. Session persistence is the Firebase Auth SDK default for the browser.

| Control | Result |
|---|---|
| Unauthenticated access to app routes | Redirect to `/login` when there is no user or profile |
| Disabled account | `beforeAccountSignedIn` blocks sign-in; AuthContext signs out if `disabled` is true |
| Domain restriction | `beforeAccountCreated` and first-profile provision require `@targetbay.com` |
| Email verification | Auto-provision now requires `emailVerified` (source fix BQ-H-05) |
| Password reset | Firebase `sendPasswordResetEmail` from the login page |
| Failed login | Client calls `recordFailedLogin`; source now hashes email and throttles |
| Logout | Client calls `recordLogout`, then `signOut` |
| Hardcoded credentials | None found in tracked source |
| MFA | Not required (BQ-L-03) |
| App Check | Production runtime requires a site key. Enforcement remains off unless `BAYIQ_ENFORCE_APP_CHECK=true` (BQ-M-03) |

Protected pages require both a Firebase user and a Firestore profile. A signed-in user without a profile is treated as unauthenticated by the SPA. Firestore still independently denies access without a valid profile.

Brute-force protection is primarily Firebase Auth's own throttling plus the `recordFailedLogin` counter. That callable is unauthenticated and remains a Medium residual without App Check.

## Roles and permission boundaries

| Action | admin | hr_finance | product_head | viewer |
|---|---|---|---|---|
| Manage users / roles | Yes | No | No | No |
| Read salary register | Yes | Yes | No | No |
| Write company financials | Yes | Yes | Assigned products only | No |
| Write infrastructure | Yes | Yes | Assigned products only | No |
| Read assigned product shares | Yes | Yes | Yes | Yes |
| Read company summary | Yes | Yes | Only with `companyAccess` | Only with `companyAccess` |
| Change own role or productIds | No | No | No | No |

Legacy `product_manager` is treated as `product_head`.

## Escalation tests

Emulator tests covered:

- Self role change to `admin` or `hr_finance` — denied
- Self `productIds` expansion — denied
- Self `companyAccess` grant — denied
- Client user-document create — denied
- Finance changing another user's role — denied
- Product head reading another product — denied
- Viewer financial writes — denied
- Disabled admin profile reads — denied

Frontend button hiding is not treated as authorization. The same writes were attempted directly against Firestore.

## Remaining auth work

- Deploy identity-blocking functions.
- Require MFA for admin and finance.
- Enforce App Check after a site key is configured.
- Confirm production email-verification UX for first-time domain users.
