import { ratioBps } from "@shared/money";
import type { CategoryAmount, FinancialSummary, InfraAmount } from "@shared/types";

function addCategories(rows: { key: string; amountMinor: number }[]): CategoryAmount[] {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.key, (totals.get(row.key) ?? 0) + row.amountMinor);
  return [...totals.entries()].filter(([, amount]) => amount !== 0).map(([categoryId, amountMinor]) => ({ categoryId, amountMinor }));
}

function addInfra(rows: { key: string; amountMinor: number }[]): InfraAmount[] {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.key, (totals.get(row.key) ?? 0) + row.amountMinor);
  return [...totals.entries()].filter(([, amount]) => amount !== 0).map(([category, amountMinor]) => ({ category, amountMinor }));
}

export function combineAssigned(parts: FinancialSummary[], currency: string, period: string): FinancialSummary {
  const products = parts.flatMap((part) => part.products).map((product) => ({ ...product }));
  const revenueMinor = products.reduce((sum, product) => sum + product.revenueMinor, 0);
  const expenseMinor = products.reduce((sum, product) => sum + product.expenseMinor, 0);
  const employeeCostMinor = products.reduce((sum, product) => sum + product.employeeCostMinor, 0);
  const infrastructureCostMinor = products.reduce((sum, product) => sum + product.infrastructureCostMinor, 0);
  const marketingCostMinor = products.reduce((sum, product) => sum + (product.marketingCostMinor ?? 0), 0);
  const aiCostMinor = products.reduce((sum, product) => sum + (product.aiCostMinor ?? 0), 0);
  const otherExpenseMinor = products.reduce((sum, product) => sum + product.otherExpenseMinor, 0);
  const netContributionMinor = revenueMinor - expenseMinor;
  for (const product of products) product.revenueContributionBps = ratioBps(product.revenueMinor, revenueMinor);
  return {
    id: `assigned_${currency}_${period}`,
    currency,
    financialPeriod: period,
    scope: "company",
    productId: null,
    revenueMinor,
    expenseMinor,
    employeeCostMinor,
    infrastructureCostMinor,
    marketingCostMinor,
    aiCostMinor,
    otherExpenseMinor,
    unallocatedExpenseMinor: 0,
    netContributionMinor,
    marginBps: ratioBps(netContributionMinor, revenueMinor),
    expenseRatioBps: ratioBps(expenseMinor, revenueMinor),
    activeProductCount: parts.reduce((sum, part) => sum + part.activeProductCount, 0),
    employeeCount: 0,
    activeEmployeeCount: 0,
    totalEmployeeCostMinor: employeeCostMinor,
    allocatedEmployeeCostMinor: employeeCostMinor,
    unallocatedEmployeeCostMinor: 0,
    allocationCompletionBps: employeeCostMinor === 0 ? null : 10_000,
    expenseByCategory: addCategories(products.flatMap((product) => product.expenseByCategory.map((category) => ({ key: category.categoryId, amountMinor: category.amountMinor })))),
    infraByCategory: addInfra(products.flatMap((product) => product.infraByCategory.map((category) => ({ key: category.category, amountMinor: category.amountMinor })))),
    products,
    reconciliationWarnings: [],
    illustrative: parts.some((part) => part.illustrative),
    updatedAt: parts[0]?.updatedAt ?? new Date().toISOString(),
  };
}

export function emptySummary(currency: string, period: string): FinancialSummary {
  return combineAssigned([], currency, period);
}
