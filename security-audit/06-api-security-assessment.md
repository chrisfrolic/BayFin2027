# API and backend security assessment

BayIQ has no REST application server. The effective API is:

1. Firestore document reads and writes, authorized by rules
2. Callable Functions: `recomputePeriodCallable`, `openReportingMonth`, `recordFailedLogin`, `recordLogout`
3. Auth blocking Functions: `beforeAccountCreated`, `beforeAccountSignedIn`
4. Firestore triggers that recompute summaries and write audit records
5. Scheduled `generateMonthlyRecurringExpenses`

## Callable authorization

| Callable | Authn | Authz after remediation |
|---|---|---|
| `recomputePeriodCallable` | Required | admin or hr_finance, active profile |
| `openReportingMonth` | Required | admin or hr_finance, active profile |
| `recordLogout` | Required | caller's own uid |
| `recordFailedLogin` | Not required | throttled; hashed email key |

`openReportingMonth` was the confirmed BFLA finding (BQ-H-04). The SPA still calls it after sign-in; non-finance callers now receive permission-denied and the client falls back without opening the month.

## Client writers

`src/services/api.ts` now checks assigned-writer permission before revenue, expense, and infrastructure saves, voids, and imports. Those checks improve UX and reduce accidental calls. Rules remain the security boundary.

Line writers store `totalAmountMinor` as the product share, matching the new rules.

## OWASP API mapping

| Risk | Assessment |
|---|---|
| BOLA / IDOR | Product and document IDs are re-checked in rules. Cross-product reads and writes were denied in emulator tests. |
| BFLA | Month-open role check added in source. Recompute already required admin/finance. |
| Mass assignment | Rules use `keys().hasOnly` on sensitive collections. Profile privilege fields are immutable to self-service updates. |
| Injection | Firestore is not SQL. Client inputs are typed in rules. No server command execution from user strings was found. |
| SSRF | No user-controlled outbound fetch in Functions was found. |
| CSRF | Firebase Auth uses bearer tokens, not cookie session APIs for Firestore. |
| XSS | No `dangerouslySetInnerHTML` usage found. CSP restricts scripts. |
| Rate limiting | Failed-login callable is throttled. Firestore itself has no app-level write rate limit beyond platform quotas. |
| CORS / headers | Hosting sets CSP, HSTS, frame denial, and content-type nosniff. |
| Excessive data | Shared-bill totals on lines were the confirmed exposure and are fixed in source. |

## Error handling

Rules deny with permission errors. The SPA maps failures to generic user messages. Functions throw `HttpsError` without returning stack traces to the client.

## Residual API risk

- `recordFailedLogin` remains unauthenticated.
- App Check is not enforced.
- Production Functions must be redeployed for source authz fixes to take effect.
