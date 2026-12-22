# Financial and employee data security

## Financial records

Revenue, expenses, infrastructure, summaries, and reports are confidential company data.

| Requirement | Result after source remediation |
|---|---|
| Users cannot change another product's revenue or expenses | Rules deny cross-product writes |
| Viewers cannot modify financial records | Rules deny viewer writes |
| Product heads limited to assigned products | `productIds` checked on parent and line writes |
| Line documents do not expose the full shared bill | `totalAmountMinor` must equal the share |
| Allocation slices must add up | `allocationsSumEquals` on parent writes |
| Summaries cannot be client-written | `financial_summaries` writes denied |
| Closed months locked | Non-admin writes denied when period is closed |
| Audit of financial changes | Server triggers write `audit_logs` / `expense_audit` |

Financial calculations stay in shared/client display code and Cloud Functions recompute. Remediation did not change contribution formulas. It changed who may write inputs and which totals may appear on product-readable lines.

UI KPIs already used `amountMinor` on lines, so storing the share in `totalAmountMinor` preserves displayed product totals.

## Employee and personal data

| Data | Who may read |
|---|---|
| Employee master and monthly salary | admin, hr_finance |
| Employee allocations | admin, hr_finance |
| Common team costs and headcount | admin, hr_finance |
| Product employee-cost share lines | assigned product readers |
| Company employee-cost summary | company access |

Product heads and viewers cannot list employees or allocations. They can read assigned share lines, which include employee name, designation, team, share amount, and `percentBps`. Full `monthlyCostMinor` is not stored on those lines.

`percentBps` remains a Medium residual because share percent plus share amount can imply salary. Removing it would change the current product-share display.

Employee exports are client-side views of data the caller can already read. Rules still prevent a product user from querying the salary register.

## Logging

Audit records store actor, action, collection, document id, product ids, period, and timestamp. They do not store salaries, passwords, or tokens. Failed-login audit no longer stores the raw email.

## Remaining financial work

- Deploy rules and Functions.
- Run recompute so historical line totals are sanitized.
- Decide whether product-readable lines should keep `percentBps`.
- Add before/after values to audit logs if investigators need them, without writing secrets.

## Continuation — salary inference

`percentBps` is no longer written to product-readable employee share lines. Product heads and assigned viewers see names and allocated amounts only. Admin and HR still see allocation percentages on the payroll register.

Authorized HR/Finance visibility is unchanged. Product cost formulas are unchanged.

Residual inference remains if a caller already knows a person is fully allocated to one visible product, or if a caller is assigned every product and sums the shares. Historical production lines may still contain `percentBps` until the sanitizer runs after approval.

Audit logs now record changed field names without amounts.
