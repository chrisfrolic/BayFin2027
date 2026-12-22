# Post-deployment validation

## Purpose

Prove production controls after an authorized release. Emulator success is not production evidence.

## Prerequisites

- Approved deploys completed.
- Dedicated production test users for each role.
- No real payroll exports during testing.

## Required permissions

- Test accounts only. No IAM changes.

## Exact commands

Record header and rules evidence after release. Do not use production admin credentials from a development workstation that is supposed to stay on emulators.

## Expected results

- Live Firestore rules match the working tree.
- Storage denies reads and writes.
- Functions reject unauthorized month-open and unverified privileged callables.
- Hosting serves the enforcing CSP and the report-only CSP.
- Role matrix checks pass for admin, HR/Finance, product head, viewer, and legacy product manager.

## Failure scenarios

- Any cross-product read or salary-register leak: roll back rules immediately.
- Sign-in lockout: roll back Functions.

## Rollback procedure

Follow `11-rollback-plan.md`.

## Verification steps

- Product isolation
- Financial write denial for viewers
- Employee salary denial for product roles
- Self role-escalation denial
- Audit log client-write denial
- Email verification gate
- App Check metrics if a site key is live
- MFA challenge on an enrolled test account

Mark each item independently verified in production only after the live check is recorded.
