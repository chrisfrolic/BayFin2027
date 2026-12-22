# Production operator approval

Date: 23 December 2026  
Project: `bayfin2027`  
Current recommendation: **NO-GO**

This form records the actions that only an operator can approve. This preflight did not perform them.

## Decision

| Question | Answer |
|---|---|
| Source and emulator remediation complete enough to prepare release? | Yes |
| Production security verified? | No |
| Safe to deploy automatically? | No |
| Safe to migrate historical production data now? | No |
| App Check enforcement approved? | No |
| MFA enforcement approved? | No |
| Release-readiness | **NO-GO** |

## Exact operator actions

Complete these in order. Stop if any step fails.

1. **Approve project targeting.** Confirm every command uses `--project bayfin2027`. Do not run bare `firebase deploy`.
2. **Record rollback points.** Save current Hosting version, Firestore rules release, Storage rules release, and Functions revisions.
3. **Export Firestore.** Take a production export before any later sanitize.
4. **Review IAM.** Confirm deploy identities and Functions service accounts have least privilege. Do not broaden roles for convenience.
5. **Deploy Firestore rules.** After approval only.
6. **Deploy deny-all Storage rules.** After approval only.
7. **Deploy Functions.** After approval only. Leave `BAYIQ_ENFORCE_APP_CHECK` unset.
8. **Approve production read-only historical dry-run.**

```bash
node scripts/sanitize-historical-financials.mjs --production-read-only --i-approve-production-read
```

9. **Review the dry-run report.** Confirm parent totals stay unchanged and only line privacy fields change.
10. **Approve historical sanitize separately.** Production apply is not authorized by this preflight. Prepare an emulator-proven apply path that still cannot run from a development shell by accident.
11. **Issue an App Check site key** and set `VITE_FIREBASE_APPCHECK_SITE_KEY` before any Hosting deploy. Production SPA runtime fails closed without it. Leave `BAYIQ_ENFORCE_APP_CHECK` unset until enforcement is separately approved.
12. **Build hosting with production env.** Confirm `VITE_USE_EMULATORS=false` and project `bayfin2027`. Set `BAYIQ_DEPLOY_APPROVED=bayfin2027` only for the approved CLI deploy.
13. **Deploy Hosting.** After backend controls are live and the App Check site key is present.
14. **Validate production.** Use dedicated test users for admin, HR/Finance, product head, viewer, and legacy product manager.
15. **Review App Check metrics** with enforcement still off. Approve enforcement only after legitimate traffic is confirmed.
16. **Confirm Identity Platform TOTP.** Enroll privileged test accounts. Do not enforce MFA until recovery is rehearsed.
17. **Configure backups, restore test, monitoring, alerting, and audit retention.**
18. **Independent production verification.** Only then reconsider sign-off.

## Approval checklist

| Item | Classification | Operator approval |
|---|---|---|
| Firestore rules deploy | Requires operator approval; Requires production verification | [ ] |
| Storage rules deploy | Requires operator approval; Requires production verification | [ ] |
| Functions deploy | Requires operator approval; Requires production verification | [ ] |
| Hosting deploy | Requires operator approval; Requires production verification | [ ] |
| Production historical read-only dry-run | Requires operator approval | [ ] |
| Production historical sanitize | Requires operator approval | [ ] |
| App Check site key | Requires operator approval | [ ] |
| App Check enforcement | Requires operator approval | [ ] |
| Identity Platform TOTP confirmation | Requires operator approval; Requires production verification | [ ] |
| Privileged MFA enforcement | Requires operator approval | [ ] |
| IAM review | Requires production verification | [ ] |
| Backup and restore | Requires operator approval | [ ] |
| Monitoring and alerting | Requires operator approval | [ ] |
| Residual salary-inference acceptance | Requires operator approval | [ ] |
| Independent production verification | Requires production verification | [ ] |

## What this preflight already verified

- Deployment docs 01–12 exist and describe order, headers, and rollback intent. **Verified locally**
- npm deploy scripts cannot publish by default. **Verified locally**
- Local development uses emulators. **Verified locally**
- Rules and Storage deny tests passed on the emulator in the previous hardening pass. **Verified in emulator**
- Historical sanitizer dry-run, parent preservation, `percentBps` removal, and idempotency passed on the emulator. **Verified in emulator**
- Production read-only command is prepared and was not executed. **Prepared for production**

## Go / no-go

**NO-GO.**

BayIQ must not be declared production-security-ready. Production remains undeployed, unmigrated, and unverified. The next authorized step is operator approval of the ordered release, not an automatic deploy.
