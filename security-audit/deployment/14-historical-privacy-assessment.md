# Historical privacy and salary-inference assessment

Date: 23 December 2026  
Production data inspected: no  
Production migration executed: no

## Sanitizer review

Script: `scripts/sanitize-historical-financials.mjs`

| Check | Result | Classification |
|---|---|---|
| Dry-run default | Yes. No writes unless `--apply`. | Verified in emulator |
| Idempotency | Second dry-run after emulator apply reported 0 updates. | Verified in emulator |
| Product associations | Report includes `productId` and parent id. | Verified in emulator |
| Shared bills | Line `totalAmountMinor` is proposed as the line share. Parent `amountMinor` is reported and not rewritten. | Verified in emulator |
| Parent totals preserved | Seeded parent totals stayed `40000` and `14000`. | Verified in emulator |
| `percentBps` removal | Proposed employee-line change deletes `percentBps` and keeps `amountMinor`. | Verified in emulator |
| Auditability | JSON report lists current vs proposed values, product, period, and parent inconsistencies. | Verified in emulator |
| Production connect without approval | Refused. | Verified locally |
| Production read-only without approval flag | Refused. | Verified locally |
| Production apply | Refused unless emulator is set; production apply is not implemented. | Verified locally |

Emulator rehearsal on 23 December 2026:

- 3 seeded documents required updates.
- Expense line `totalAmountMinor` `40000 -> 20000` while parent remained `40000`.
- Infrastructure line `totalAmountMinor` `14000 -> 5000` while parent remained `14000`.
- Employee line `percentBps 5000` proposed for deletion.
- Parent slice amounts matched line `amountMinor`.
- Apply ran only on the emulator.
- Repeat dry-run found 0 remaining updates.

The dry-run report contains financial amounts and historical allocation percents. Store production output in a restricted location.

## Prepared production read-only dry-run

Do not run this without written operator approval.

```bash
# PREPARED ONLY. NOT EXECUTED.
# Requires read-only production credentials and approval.
# This command does not write.
node scripts/sanitize-historical-financials.mjs --production-read-only --i-approve-production-read
```

Equivalent npm script, also not executed:

```bash
npm run migrate:financials:production-read-only
```

Expected result after approval: a JSON report of production documents whose line totals or `percentBps` still leak shared-bill or salary-inference data. Production counts remain unknown until that approved read.

## Salary inference assessment

Removing `percentBps` from new product-readable lines closes the direct inversion `salary = share / percent`. Source rules also hide salary registers and allocation documents from product roles. Residual inference remains because product cost reporting must still show allocated amounts.

### Single-product 100% allocation

If one employee is allocated entirely to BayEngage, the BayEngage share equals that employee's monthly cost. A product head who can see the named share learns the salary without a percent field. This is inherent to named product payroll reporting.

Classification: residual privacy risk. Requires operator acceptance or a design change.

### Multiple-product allocations

A BayEngage-only user sees only the BayEngage share. Without `percentBps` and without the other products' shares, the full salary is not directly recoverable. Approximation remains if the user knows the person works only on that product.

Classification: improved in source; residual approximation risk.

### Users assigned to every product

`employeeShareProductIds()` returns every assigned product when the filter is `all`. A user assigned every product can read every named share and sum them to the salary. Company-access viewers without `productIds` cannot read named shares, but `canReadProduct()` still lets them read every product summary, including `employeeCostMinor`.

Classification: authorized by current assignment model; residual if "every product" is granted loosely.

### Historical allocation records

Production `employee_cost_lines` may still contain `percentBps` until sanitize. Product roles can still invert those historical documents after rules deploy if the field remains. Closed periods are not rewritten by ordinary month-open recompute.

Classification: Requires operator approval for production dry-run and later sanitize; Requires production verification.

### Combined API responses

A product user can combine:

- named share lines (`amountMinor`, name, product)
- product summary `employeeCostMinor`
- product expense and infrastructure shares

If the product has one named employee, summary employee cost equals that share. Combining APIs does not restore hidden percents, but it confirms the named share is the whole product payroll.

HR/Finance can still read salaries, allocations, and percents. That is required payroll visibility.

### Exported reports

Product employee exports include allocated cost, not monthly salary or percent. Company employee exports for Admin/HR include monthly cost. Product contribution reports include `employeeCostMinor` totals.

Classification: Verified locally from source. Requires production verification after hosting deploy.

## Privacy-preserving design recommendation

Keep legitimate product cost reporting and HR/Finance payroll visibility. Do not hide product employee-cost totals from people who must manage that product.

Implemented in source after this preflight:

1. Named shares stay with Admin, HR / Finance, and assigned Product Heads.
2. Viewers see product employee-cost totals only.
3. Salary, monthly cost, and allocation percents stay on Admin/HR collections.
4. New product-readable lines omit `percentBps`. Historical sanitize is still pending approval.

Still recommended:

5. Treat 100% single-product allocations as residual Product Head risk.
6. Grant every-product `productIds` only to roles allowed to reconstruct payroll.
7. Do not put salary or percent back onto product-readable lines.

This design preserves contribution formulas: product employee cost remains the sum of that product's shares. HR/Finance continue to see the payroll register.

## Historical privacy decision

Emulator sanitizer behavior is acceptable for a later approved production dry-run. Production historical privacy is **not verified**. Salary inference is reduced, not eliminated.
