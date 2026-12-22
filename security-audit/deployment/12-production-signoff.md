# Production sign-off

## Purpose

Record whether BayIQ meets the production-security acceptance criteria.

## Prerequisites

- All deployment documents in this folder reviewed.
- Production evidence attached for every live control.

## Required permissions

- Independent reviewer with production read access after approval.

## Exact commands

None. Sign-off is a review of evidence, not a deploy.

## Expected results

BayIQ is production-security-ready only when every acceptance criterion is met with production evidence.

## Failure scenarios

- Emulator-only evidence cannot close a production criterion.
- Unresolved High findings without documented risk acceptance block sign-off.

## Rollback procedure

If sign-off is refused after a partial release, follow `11-rollback-plan.md`.

## Verification steps

| Criterion | Current status |
|---|---|
| No unresolved Critical vulnerabilities | Met in source |
| No unresolved High without risk acceptance | Not met: production rules/functions/storage remain undeployed |
| Firestore production rules deployed and verified | Pending operator action |
| Storage production rules deployed and verified | Pending operator action |
| Cloud Functions production deployment verified | Pending operator action |
| App Check enforcement validated | Pending site key and approval |
| Privileged MFA verified or compensating control approved | Pending Identity Platform confirmation and approval |
| Email verification enforced | Fixed in source and emulator rules; pending production deploy |
| Financial and employee isolation verified | Met on emulator; pending production verification |
| Historical financial remediation completed | Emulator rehearsal done; production not inspected or modified |
| CSP reviewed and validated | Report-only policy prepared; production headers unchanged |
| All roles pass production authorization tests | Pending |
| No production secrets exposed | Met in tracked source |
| Security regression tests pass | Met locally |
| Rollback procedures documented | Met |
| Independent production verification completed | Not started |

**Decision: BayIQ is not production-security-ready.**
