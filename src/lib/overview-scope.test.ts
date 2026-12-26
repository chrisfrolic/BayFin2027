import { describe, expect, it, vi } from "vitest";
import type { FinancialSummary, ProductFigures, UserProfile } from "@shared/types";
import { summaryDocId } from "@shared/finance";
import {
  loadOverviewSummary,
  overviewProductSelectValue,
  overviewSummaryQueryKey,
  resolveOverviewProductId,
} from "./overview-scope";

const PRODUCTS = ["bayreviews", "bayengage", "bayrewards", "inboxeagle", "cuezoe", "b2b"] as const;

function profile(role: UserProfile["role"], productIds: string[]): UserProfile {
  return {
    id: role,
    email: `${role}@example.com`,
    displayName: role,
    role,
    productIds,
    companyAccess: role === "admin" || role === "hr_finance",
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
}

function figures(productId: string, revenueMinor: number, expenseMinor: number): ProductFigures {
  return {
    productId,
    revenueMinor,
    expenseMinor,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor: 0,
    aiCostMinor: 0,
    otherExpenseMinor: expenseMinor,
    netContributionMinor: revenueMinor - expenseMinor,
    marginBps: null,
    expenseRatioBps: null,
    revenueContributionBps: null,
    expenseByCategory: [],
    infraByCategory: [],
  };
}

function summary(productId: string | null, revenueMinor: number, expenseMinor: number): FinancialSummary {
  const products = productId ? [figures(productId, revenueMinor, expenseMinor)] : PRODUCTS.map((id, index) => figures(id, 1000 * (index + 1), 100 * (index + 1)));
  return {
    id: summaryDocId("USD", "2026-12", productId),
    currency: "USD",
    financialPeriod: "2026-12",
    scope: productId ? "product" : "company",
    productId,
    revenueMinor,
    expenseMinor,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor: 0,
    aiCostMinor: 0,
    otherExpenseMinor: expenseMinor,
    unallocatedExpenseMinor: 0,
    netContributionMinor: revenueMinor - expenseMinor,
    marginBps: null,
    expenseRatioBps: null,
    activeProductCount: products.length,
    employeeCount: 0,
    activeEmployeeCount: 0,
    totalEmployeeCostMinor: 0,
    allocatedEmployeeCostMinor: 0,
    unallocatedEmployeeCostMinor: 0,
    allocationCompletionBps: null,
    expenseByCategory: [],
    infraByCategory: [],
    products,
    reconciliationWarnings: [],
    illustrative: false,
    updatedAt: "2026-12-26T00:00:00.000Z",
  };
}

describe("overview product switching", () => {
  it("changes the summary query key when the selected product changes", () => {
    const head = profile("product_head", ["bayreviews", "bayrewards", "inboxeagle", "b2b"]);
    const reviews = overviewSummaryQueryKey("USD", "2026-12", "bayreviews", head, "scope");
    const b2b = overviewSummaryQueryKey("USD", "2026-12", "b2b", head, "scope");
    expect(reviews).not.toEqual(b2b);
    expect(reviews[3]).toBe("bayreviews");
    expect(b2b[3]).toBe("b2b");
  });

  it("keeps a distinct query key for every named product and All products", () => {
    const admin = profile("admin", []);
    const keys = ["all", ...PRODUCTS].map((productId) => overviewSummaryQueryKey("USD", "2026-12", productId, admin, "scope").join("|"));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("loads the selected product summary instead of another product", async () => {
    const getSummary = vi.fn(async (_currency: string, _period: string, productId: string | null) => {
      if (productId === "bayreviews") return summary("bayreviews", 40_000, 10_000);
      if (productId === "b2b") return summary("b2b", 170_000, 82_900);
      return summary(productId, 1, 1);
    });
    const head = profile("product_head", ["bayreviews", "bayrewards", "inboxeagle", "b2b"]);
    const result = await loadOverviewSummary("USD", "2026-12", head, "bayreviews", getSummary);
    expect(getSummary).toHaveBeenCalledWith("USD", "2026-12", "bayreviews");
    expect(getSummary).not.toHaveBeenCalledWith("USD", "2026-12", "b2b");
    expect(result?.productId).toBe("bayreviews");
    expect(result?.revenueMinor).toBe(40_000);
    expect(result?.products.map((item) => item.productId)).toEqual(["bayreviews"]);
  });

  it("loads the company summary for All products when the role has company access", async () => {
    const getSummary = vi.fn(async (_currency: string, _period: string, productId: string | null) => summary(productId, 210_000, 42_000));
    const finance = profile("hr_finance", []);
    const result = await loadOverviewSummary("USD", "2026-12", finance, "all", getSummary);
    expect(getSummary).toHaveBeenCalledWith("USD", "2026-12", null);
    expect(result?.scope).toBe("company");
    expect(result?.productId).toBeNull();
  });

  it("refuses an unassigned product for Product Head and Viewer", async () => {
    const getSummary = vi.fn(async () => summary("b2b", 170_000, 82_900));
    await expect(loadOverviewSummary("USD", "2026-12", profile("product_head", ["bayreviews"]), "b2b", getSummary)).resolves.toBeNull();
    await expect(loadOverviewSummary("USD", "2026-12", profile("viewer", ["bayreviews"]), "b2b", getSummary)).resolves.toBeNull();
    expect(getSummary).not.toHaveBeenCalled();
  });

  it("maps dropdown labels to product ids rather than product codes", () => {
    const head = profile("product_head", ["bayreviews", "b2b"]);
    expect(resolveOverviewProductId(head, "bayreviews", ["bayreviews", "b2b"])).toBe("bayreviews");
    expect(overviewProductSelectValue(head, "all", ["bayreviews", "b2b"])).toBe("bayreviews");
    expect(overviewProductSelectValue(profile("admin", []), "all", [...PRODUCTS])).toBe("all");
    expect(overviewProductSelectValue(profile("admin", []), "missing", [...PRODUCTS])).toBe("all");
  });
});
