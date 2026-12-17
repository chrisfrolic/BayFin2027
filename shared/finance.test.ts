import { describe, expect, it } from "vitest";
import { buildPeriodSummary, prepareAllocation, productView, splitByBasisPoints } from "./finance";
import { ILLUSTRATIVE_INFRA, ILLUSTRATIVE_PRODUCTS, INFRA_SPLIT_BPS, productExpenseMinor } from "./illustrative";
import { formatBps, formatDelta, formatMoney, parseMoneyToMinor, percentChangeBps, ratioBps } from "./money";
import { financialYearPeriods, periodsBetween, shiftPeriod } from "./periods";

describe("money", () => {
  it("rounds ratios half up and refuses zero revenue", () => {
    expect(ratioBps(6_912_000, 12_450_000)).toBe(5552);
    expect(ratioBps(5_538_000, 12_450_000)).toBe(4448);
    expect(formatBps(5552)).toBe("55.5%");
    expect(formatBps(4448)).toBe("44.5%");
    expect(ratioBps(100, 0)).toBeNull();
    expect(formatBps(null)).toBe("—");
  });

  it("formats money from minor units and parses input", () => {
    expect(formatMoney(12_450_000, "USD")).toBe("$124,500.00");
    expect(formatMoney(638_800, "USD")).toBe("$6,388.00");
    expect(formatMoney(-250, "USD")).toBe("-$2.50");
    expect(parseMoneyToMinor("1,245.50")).toBe(124_550);
    expect(parseMoneyToMinor("-20.5")).toBe(-2050);
    expect(() => parseMoneyToMinor("12.345")).toThrow(/2 decimal/);
  });

  it("measures change against the previous period", () => {
    expect(percentChangeBps(12_450_000, 11_940_000)).toBe(427);
    expect(formatDelta(427)).toBe("+4.3%");
    expect(percentChangeBps(50, 0)).toBeNull();
    expect(percentChangeBps(-50, -100)).toBe(5000);
  });
});

describe("allocations", () => {
  it("gives leftover cents to the largest share", () => {
    const slices = splitByBasisPoints(100, [
      { productId: "a", percentBps: 3333 },
      { productId: "b", percentBps: 3333 },
      { productId: "c", percentBps: 3334 },
    ]);
    expect(slices.map((slice) => slice.amountMinor)).toEqual([33, 33, 34]);
    expect(slices.reduce((sum, slice) => sum + slice.amountMinor, 0)).toBe(100);
  });

  it("rejects negative and incomplete allocations", () => {
    expect(() => splitByBasisPoints(100, [{ productId: "a", percentBps: -1 }, { productId: "b", percentBps: 10_001 }])).toThrow(
      /Negative/,
    );
    expect(() =>
      prepareAllocation({
        amountMinor: 10_000,
        method: "percentage",
        rows: [
          { productId: "a", percentBps: 4000 },
          { productId: "b", percentBps: 5000 },
        ],
      }),
    ).toThrow(/100%/);
  });

  it("supports direct, equal, revenue, and manual methods", () => {
    expect(prepareAllocation({ amountMinor: 10_000, method: "direct", rows: [{ productId: "bayengage" }] })).toEqual([
      { productId: "bayengage", percentBps: 10_000, amountMinor: 10_000 },
    ]);
    const equal = prepareAllocation({
      amountMinor: 100, 
      method: "equal",
      rows: [{ productId: "a" }, { productId: "b" }, { productId: "c" }],
    });
    expect(equal.reduce((sum, slice) => sum + slice.amountMinor, 0)).toBe(100);
    const revenue = prepareAllocation({
      amountMinor: 1000,
      method: "revenue",
      rows: [{ productId: "a" }, { productId: "b" }],
      revenueWeights: [
        { productId: "a", weight: 7500 },
        { productId: "b", weight: 2500 },
      ],
    });
    expect(revenue).toEqual([
      { productId: "a", percentBps: 7500, amountMinor: 750 },
      { productId: "b", percentBps: 2500, amountMinor: 250 },
    ]);
    const manual = prepareAllocation({
      amountMinor: -100,
      method: "manual",
      rows: [
        { productId: "a", amountMinor: -40 },
        { productId: "b", amountMinor: -60 },
      ],
    });
    expect(manual.reduce((sum, slice) => sum + slice.amountMinor, 0)).toBe(-100);
  });
});

describe("period summary", () => {
  const december = buildPeriodSummary({
    productIds: ILLUSTRATIVE_PRODUCTS.map((product) => product.productId),
    activeProductCount: 5,
    accrueUnallocatedEmployees: false,
    revenues: ILLUSTRATIVE_PRODUCTS.map((product) => ({
      id: `rev-${product.productId}`,
      productId: product.productId,
      amountMinor: product.revenueMinor,
      status: "posted" as const,
    })),
    expenses: ["operations", "marketing", "tools", "other"].map((categoryId) => ({
      id: categoryId,
      categoryId,
      status: "posted" as const,
      amountMinor: ILLUSTRATIVE_PRODUCTS.reduce(
        (sum, product) => sum + product[`${categoryId}Minor` as "operationsMinor"],
        0,
      ),
      allocations: ILLUSTRATIVE_PRODUCTS.map((product) => ({
        productId: product.productId,
        amountMinor: product[`${categoryId}Minor` as "operationsMinor"],
      })),
    })),
    infrastructure: ILLUSTRATIVE_INFRA.map((item) => ({
      id: item.id,
      infraCategory: item.category,
      amountMinor: item.amountMinor,
      status: "posted" as const,
      allocations: splitByBasisPoints(item.amountMinor, [...INFRA_SPLIT_BPS]),
    })),
    employeeAllocations: ILLUSTRATIVE_PRODUCTS.map((product) => ({
      id: product.productId,
      employeeId: product.productId,
      monthlyCostMinor: product.employeeMinor,
      allocations: [{ productId: product.productId, amountMinor: product.employeeMinor }],
    })),
    employees: ILLUSTRATIVE_PRODUCTS.map((product) => ({
      id: product.productId,
      employmentStatus: "active" as const,
      monthlyCostMinor: product.employeeMinor,
    })),
  });

  it("matches the illustrative company totals", () => {
    expect(december.revenueMinor).toBe(12_450_000);
    expect(december.expenseMinor).toBe(5_538_000);
    expect(december.netContributionMinor).toBe(6_912_000);
    expect(december.marginBps).toBe(5552);
    expect(december.expenseRatioBps).toBe(4448);
    expect(december.reconciliationWarnings).toEqual([]);
    expect(december.unallocatedExpenseMinor).toBe(0);
    for (const product of ILLUSTRATIVE_PRODUCTS) {
      const figure = december.products.find((item) => item.productId === product.productId);
      expect(figure?.expenseMinor).toBe(productExpenseMinor(product));
      expect(figure?.netContributionMinor).toBe(product.revenueMinor - productExpenseMinor(product));
    }
  });

  it("keeps a product view inside that product", () => {
    const bayengage = productView(december, "bayengage");
    expect(bayengage.revenueMinor).toBe(5_000_000);
    expect(bayengage.expenseMinor).toBe(2_000_000);
    expect(bayengage.netContributionMinor).toBe(3_000_000);
    expect(bayengage.products).toHaveLength(1);
  });

  it("handles refunds, zero revenue, voids, and inactive employees", () => {
    const summary = buildPeriodSummary({
      productIds: ["one"],
      activeProductCount: 1,
      accrueUnallocatedEmployees: true,
      revenues: [
        { id: "sale", productId: "one", amountMinor: 10_000, status: "posted" },
        { id: "refund", productId: "one", amountMinor: -2_500, status: "posted" },
        { id: "voided", productId: "one", amountMinor: 99_999, status: "void" },
      ],
      expenses: [],
      infrastructure: [],
      employeeAllocations: [],
      employees: [
        { id: "active-missing", employmentStatus: "active", monthlyCostMinor: 1_000 },
        { id: "former", employmentStatus: "inactive", monthlyCostMinor: 9_000 },
      ],
    });
    expect(summary.revenueMinor).toBe(7_500);
    expect(summary.expenseMinor).toBe(1_000);
    expect(summary.netContributionMinor).toBe(6_500);
    expect(summary.unallocatedEmployeeCostMinor).toBe(1_000);
    expect(summary.marginBps).not.toBeNull();
    const empty = buildPeriodSummary({
      productIds: ["one"],
      activeProductCount: 1,
      accrueUnallocatedEmployees: false,
      revenues: [],
      expenses: [{ id: "rent", categoryId: "operations", amountMinor: 500, status: "posted", allocations: [] }],
      infrastructure: [],
      employeeAllocations: [],
      employees: [],
    });
    expect(empty.revenueMinor).toBe(0);
    expect(empty.marginBps).toBeNull();
    expect(empty.expenseRatioBps).toBeNull();
    expect(empty.netContributionMinor).toBe(-500);
    expect(empty.unallocatedExpenseMinor).toBe(500);
    expect(empty.reconciliationWarnings).toEqual([]);
  });

  it("warns when allocations exceed the recorded amount", () => {
    const summary = buildPeriodSummary({
      productIds: ["one"],
      activeProductCount: 1,
      accrueUnallocatedEmployees: false,
      revenues: [{ id: "rev", productId: "one", amountMinor: 1_000, status: "posted" }],
      expenses: [
        {
          id: "over",
          categoryId: "operations",
          amountMinor: 100,
          status: "posted",
          allocations: [{ productId: "one", amountMinor: 140 }],
        },
      ],
      infrastructure: [],
      employeeAllocations: [],
      employees: [],
    });
    expect(summary.reconciliationWarnings.some((warning) => warning.includes("exceed"))).toBe(true);
  });
});

describe("periods", () => {
  it("walks months and financial years without floating dates", () => {
    expect(shiftPeriod("2026-01", -1)).toBe("2025-12");
    expect(periodsBetween("2026-11", "2027-01")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(financialYearPeriods(4, "2026-12", "current")[0]).toBe("2026-04");
    expect(financialYearPeriods(4, "2026-12", "previous")[0]).toBe("2025-04");
  });
});
