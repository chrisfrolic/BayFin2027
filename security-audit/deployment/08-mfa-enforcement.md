# MFA enforcement

## Purpose

Prepare Firebase Authentication TOTP MFA for privileged accounts without enforcing it on production users.

## Prerequisites

- Identity Platform enabled on `bayfin2027` if the current Auth plan does not already allow TOTP MFA.
- Users can open `/security` after sign-in.
- Explicit approval before requiring MFA.

## Required permissions

- Firebase Authentication admin.
- No production MFA enforcement without authorization.

## Exact commands

No production command is authorized by this package. Enrollment uses the in-app Security page, which calls Firebase Auth TOTP APIs.

## Expected results

- Users can enroll an authenticator.
- Sign-in with an enrolled factor requires the current TOTP code.
- Recovery is administrator-assisted in the Firebase console. BayIQ does not store backup codes or a custom cryptographic MFA scheme.

## Failure scenarios

- If Identity Platform / TOTP is unavailable, enrollment fails with a clear message. Document the plan limitation and enable the supported Firebase capability.
- Do not add a homemade OTP implementation.

## Rollback procedure

Unenroll factors from the Firebase console for affected users. Do not disable email/password or Google providers as a rollback.

## Verification steps

- Enroll a non-production test admin.
- Sign out and confirm the authenticator challenge appears.
- Confirm a password-only session cannot skip the challenge.
- Privileged-account enforcement remains pending approval.
