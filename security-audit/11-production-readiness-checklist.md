# Production readiness checklist

BayIQ is **not** production-security-ready. Source remediation and emulator tests passed. Live production still needs authorized deploys and independent verification.

Status words used below: fixed in source, tested in emulator, deployment prepared, pending operator action. Nothing in this continuation was deployed to production or independently verified in production.

## Acceptance criteria

| Criterion | Status |
|---|---|
| No known unresolved Critical vulnerabilities | Met in source |
| No unresolved High without documented risk acceptance | **Not met for production** — BQ-H-09 remains undeployed; earlier High fixes are also undeployed |
| Firestore production rules deployed and verified | Pending operator action |
| Storage production rules deployed and verified | Pending operator action |
| Cloud Functions production deployment verified | Pending operator action |
| App Check enforcement validated | Pending site key and approval |
| Privileged MFA verified or compensating control approved | Pending Identity Platform confirmation and approval |
| Email verification enforced | Fixed in source; tested in emulator rules; pending production deploy |
| Financial and employee data isolation verified | Tested in emulator; pending production verification |
| Historical financial data remediation completed | Emulator rehearsal done; production not inspected or modified |
| CSP reviewed and validated | Source CSP tightened; live headers unchanged |
| All application roles pass production authorization tests | Pending |
| No production secrets exposed in tracked source | Met |
| Security regression tests pass | Met locally: 61 unit tests, 21 rules tests |
| Rollback procedures documented | Met in `security-audit/deployment/11-rollback-plan.md` |
| Independent production security verification completed | Not started |

## Required before production sign-off

- [ ] Authorize and deploy Firestore rules
- [ ] Authorize and deploy deny-all Storage rules
- [ ] Authorize and deploy Functions
- [ ] Approve a production read-only historical dry-run, then a separate apply
- [ ] Deploy hosting after backend controls are live
- [ ] Issue an App Check site key and validate legitimate traffic before enforcement
- [ ] Confirm Identity Platform TOTP and enroll privileged test accounts
- [ ] Confirm production rules with dedicated test users for admin, finance, product head, viewer, and legacy product manager
- [ ] Review Function service-account IAM
- [ ] Configure backup and alerting
- [ ] Complete independent production verification

## Completed in this continuation

- [x] Local `.env.development` uses emulators
- [x] Salary-inference field removed from product-readable shares in source
- [x] Email verification required by working-tree rules
- [x] Deploy guards prepared, including `firebase.json` predeploy approval
- [x] Viewers denied named employee shares in source and emulator
- [x] First-party inline styles removed; enforcing CSP no longer allows `style-src-elem 'unsafe-inline'`
- [x] Rollback and release runbooks written

## Risk acceptance

No High risk was accepted by this assessment. Keeping production on the current release remains an explicit High-risk operator decision.

## Sign-off statement

Working tree status: remaining source-fixable High and Medium items were remediated or prepared, and emulator regression passed.  
Production status: unchanged by this assessment.  
Do not treat passing unit tests, emulator rules tests, or a hosting deploy as proof that BayIQ is secure.
