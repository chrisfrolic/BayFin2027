import { describe, expect, it } from "vitest";
import type { FinancialSummary, ProductFigures } from "@shared/types";
import { combineAssigned } from "./combine";

function figures(productId: string, revenueMinor: number, marketingCostMinor: number): ProductFigures {
  return {
    productId,
    revenueMinor,
    expenseMinor: marketingCostMinor,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor,
    aiCostMinor: 0,
    otherExpenseMinor: 0,
    netContributionMinor: revenueMinor - marketingCostMinor,
    marginBps: null,
    expenseRatioBps: null,
    revenueContributionBps: null,
    expenseByCategory: [],
    infraByCategory: [],
  };
}

function summary(productId: string, revenueMinor: number, marketingCostMinor: number): FinancialSummary {
  const product = figures(productId, revenueMinor, marketingCostMinor);
  return {
    id: `USD_2026-12_${productId}`,
    currency: "USD",
    financialPeriod: "2026-12",
    scope: "product",
    productId,
    revenueMinor,
    expenseMinor: marketingCostMinor,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor,
    aiCostMinor: 0,
    otherExpenseMinor: 0,
    unallocatedExpenseMinor: 0,
    netContributionMinor: revenueMinor - marketingCostMinor,
    marginBps: null,
    expenseRatioBps: null,
    activeProductCount: 1,
    employeeCount: 0,
    activeEmployeeCount: 0,
    totalEmployeeCostMinor: 0,
    allocatedEmployeeCostMinor: 0,
    unallocatedEmployeeCostMinor: 0,
    allocationCompletionBps: null,
    infraByCategory: [],
    expenseByCategory: [],
    products: [product],
    reconciliationWarnings: [],
    illustrative: false,
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
}

describe("assigned product report totals", () => {
  it("combines every assigned product instead of only the first product", () => {
    const combined = combineAssigned([
      summary("bayengage", 50_000, 10_000),
      summary("inboxeagle", 20_000, 4_000),
    ], "USD", "2026-12");
    expect(combined.products.map((item) => item.productId)).toEqual(["bayengage", "inboxeagle"]);
    expect(combined.revenueMinor).toBe(70_000);
    expect(combined.marketingCostMinor).toBe(14_000);
    expect(combined.expenseMinor).toBe(14_000);
  });
});
