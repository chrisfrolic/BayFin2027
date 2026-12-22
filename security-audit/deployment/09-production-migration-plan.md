# Production migration plan

## Purpose

Sanitize historical product-readable lines after rules and Functions are live:

- `expense_lines.totalAmountMinor` becomes the product share
- `infrastructure_lines.totalAmountMinor` becomes the product share
- `employee_cost_lines.percentBps` is removed

Parent bill totals stay on parent documents. Financial formulas stay unchanged.

## Prerequisites

- Emulator dry-run completed.
- Production read access approved separately. This assessment did not read production financial documents.
- Explicit approval before any production write.

## Required permissions

- Emulator: local only.
- Production dry-run: read-only Firestore access, after approval.
- Production apply: write access, after a second approval.

## Exact commands

Emulator rehearsal:

```bash
npm run migrate:financials:emulator
```

The sanitizer refuses to connect unless `FIRESTORE_EMULATOR_HOST` is set.

## Expected results

Emulator rehearsal on 23 December 2026:

- Dry-run found 3 seeded documents requiring updates.
- Apply rewrote share totals and removed `percentBps`.
- Second dry-run found 0 remaining updates.

Production counts are unknown until an approved read-only dry-run.

## Failure scenarios

- Running apply against `bayfin2027` without the emulator is refused.
- Recompute after Functions deploy also sanitizes open periods, but historical closed periods still need the reviewed script.

## Rollback procedure

Restore affected documents from a Firestore export taken immediately before apply. Parent documents are not modified by this script.

## Verification steps

- Compare current vs proposed values in the dry-run report.
- Confirm product users cannot read another product's share.
- Confirm repeated execution reports zero updates.
