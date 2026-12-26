import { describe, expect, it } from "vitest";
import { assertAllocationSlices, buildPeriodSummary, prepareAllocation, productView, splitByBasisPoints } from "./finance";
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

  it("rejects allocation slices that do not reconcile to the parent amount", () => {
    expect(() => assertAllocationSlices(10_000, [
      { productId: "a", percentBps: 5000, amountMinor: 4000 },
      { productId: "b", percentBps: 5000, amountMinor: 4000 },
    ])).toThrow(/equal the transaction amount/);
    expect(() => assertAllocationSlices(10_000, [
      { productId: "a", percentBps: 10_000, amountMinor: 10_000 },
      { productId: "a", percentBps: 0, amountMinor: 0 },
    ])).toThrow(/once/);
    expect(() => assertAllocationSlices(10_000, [], true)).not.toThrow();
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

  it("counts common headcount once and allocates the common cost across products", () => {
    const summary = buildPeriodSummary({
      productIds: ["bayengage", "bayrewards"],
      activeProductCount: 2,
      accrueUnallocatedEmployees: false,
      revenues: [],
      expenses: [],
      infrastructure: [],
      employees: [
        { id: "emp-01", employmentStatus: "active", monthlyCostMinor: 100_000 },
        { id: "common_USD_2026-12", employmentStatus: "active", monthlyCostMinor: 200_000, headcount: 4 },
      ],
      employeeAllocations: [
        { id: "emp-01_2026-12", employeeId: "emp-01", monthlyCostMinor: 100_000, allocations: [{ productId: "bayengage", amountMinor: 100_000 }] },
        {
          id: "common_USD_2026-12",
          employeeId: "common_USD_2026-12",
          monthlyCostMinor: 200_000,
          allocations: [
            { productId: "bayengage", amountMinor: 120_000 },
            { productId: "bayrewards", amountMinor: 80_000 },
          ],
        },
      ],
    });
    expect(summary.employeeCount).toBe(5);
    expect(summary.totalEmployeeCostMinor).toBe(300_000);
    expect(summary.allocatedEmployeeCostMinor).toBe(300_000);
    expect(summary.products.find((product) => product.productId === "bayengage")?.employeeCostMinor).toBe(220_000);
    expect(summary.products.find((product) => product.productId === "bayrewards")?.employeeCostMinor).toBe(80_000);
  });

  it("adds 4 common employees to 56 individual employees without duplicating the common cost", () => {
    const employees = Array.from({ length: 56 }, (_, index) => ({
      id: `emp-${index + 1}`,
      employmentStatus: "active" as const,
      monthlyCostMinor: 0,
    }));
    const allocations = prepareAllocation({
      amountMinor: 200_000,
      method: "percentage",
      rows: [
        { productId: "bayengage", percentBps: 3_000 },
        { productId: "bayrewards", percentBps: 2_000 },
        { productId: "inboxeagle", percentBps: 3_000 },
        { productId: "bayreviews", percentBps: 2_000 },
      ],
    });
    expect(allocations).toEqual([
      { productId: "bayengage", percentBps: 3_000, amountMinor: 60_000 },
      { productId: "bayrewards", percentBps: 2_000, amountMinor: 40_000 },
      { productId: "inboxeagle", percentBps: 3_000, amountMinor: 60_000 },
      { productId: "bayreviews", percentBps: 2_000, amountMinor: 40_000 },
    ]);
    const summary = buildPeriodSummary({
      productIds: ["bayengage", "bayreviews", "bayrewards", "cuezoe", "inboxeagle"],
      activeProductCount: 5,
      accrueUnallocatedEmployees: false,
      revenues: [],
      expenses: [],
      infrastructure: [],
      employees: [
        ...employees,
        { id: "USD_2026-12", employmentStatus: "active", monthlyCostMinor: 200_000, headcount: 4 },
      ],
      employeeAllocations: [
        { id: "USD_2026-12", employeeId: "USD_2026-12", monthlyCostMinor: 200_000, allocations },
      ],
    });
    expect(summary.employeeCount).toBe(60);
    expect(summary.totalEmployeeCostMinor).toBe(200_000);
    expect(summary.allocatedEmployeeCostMinor).toBe(200_000);
    expect(summary.products.find((product) => product.productId === "bayengage")?.employeeCostMinor).toBe(60_000);
    expect(summary.products.find((product) => product.productId === "bayrewards")?.employeeCostMinor).toBe(40_000);
    expect(summary.products.find((product) => product.productId === "inboxeagle")?.employeeCostMinor).toBe(60_000);
    expect(summary.products.find((product) => product.productId === "bayreviews")?.employeeCostMinor).toBe(40_000);
    expect(summary.products.find((product) => product.productId === "cuezoe")?.employeeCostMinor).toBe(0);
    expect(productView(summary, "bayengage").employeeCostMinor).toBe(60_000);
    expect(() => prepareAllocation({
      amountMinor: 200_000,
      method: "percentage",
      rows: [
        { productId: "bayengage", percentBps: 3_000 },
        { productId: "bayrewards", percentBps: 2_000 },
      ],
    })).toThrow(/100%/);
  });

  it("allocates the common monthly cost directly without multiplying by headcount", () => {
    const allocations = prepareAllocation({
      amountMinor: 302_400,
      method: "percentage",
      rows: [
        { productId: "bayengage", percentBps: 4_500 },
        { productId: "bayreviews", percentBps: 2_000 },
        { productId: "bayrewards", percentBps: 1_000 },
        { productId: "cuezoe", percentBps: 1_500 },
        { productId: "inboxeagle", percentBps: 1_000 },
      ],
    });
    expect(allocations).toEqual([
      { productId: "bayengage", percentBps: 4_500, amountMinor: 136_080 },
      { productId: "bayreviews", percentBps: 2_000, amountMinor: 60_480 },
      { productId: "bayrewards", percentBps: 1_000, amountMinor: 30_240 },
      { productId: "cuezoe", percentBps: 1_500, amountMinor: 45_360 },
      { productId: "inboxeagle", percentBps: 1_000, amountMinor: 30_240 },
    ]);
    expect(allocations.reduce((sum, slice) => sum + slice.amountMinor, 0)).toBe(302_400);
    const summary = buildPeriodSummary({
      productIds: ["bayengage", "bayreviews", "bayrewards", "cuezoe", "inboxeagle"],
      activeProductCount: 5,
      accrueUnallocatedEmployees: false,
      revenues: [],
      expenses: [],
      infrastructure: [],
      employees: [
        { id: "USD_2026-12", employmentStatus: "active", monthlyCostMinor: 302_400, headcount: 4 },
      ],
      employeeAllocations: [
        { id: "USD_2026-12", employeeId: "USD_2026-12", monthlyCostMinor: 302_400, allocations },
      ],
    });
    expect(summary.employeeCount).toBe(4);
    expect(summary.totalEmployeeCostMinor).toBe(302_400);
    expect(summary.products.find((product) => product.productId === "bayengage")?.employeeCostMinor).toBe(136_080);
    expect(summary.products.find((product) => product.productId === "bayreviews")?.employeeCostMinor).toBe(60_480);
    expect(summary.products.find((product) => product.productId === "bayrewards")?.employeeCostMinor).toBe(30_240);
    expect(summary.products.find((product) => product.productId === "cuezoe")?.employeeCostMinor).toBe(45_360);
    expect(summary.products.find((product) => product.productId === "inboxeagle")?.employeeCostMinor).toBe(30_240);
  });

  it("includes every common team once in headcount, company cost, and product shares", () => {
    const summary = buildPeriodSummary({
      productIds: ["bayengage", "bayreviews"],
      activeProductCount: 2,
      accrueUnallocatedEmployees: false,
      revenues: [],
      expenses: [],
      infrastructure: [],
      employees: [
        { id: "emp-01", employmentStatus: "active", monthlyCostMinor: 100_000 },
        { id: "team-ops", employmentStatus: "active", monthlyCostMinor: 302_400, headcount: 4 },
        { id: "team-deliverability", employmentStatus: "active", monthlyCostMinor: 211_500, headcount: 3 },
      ],
      employeeAllocations: [
        { id: "emp-01_2026-12", employeeId: "emp-01", monthlyCostMinor: 100_000, allocations: [{ productId: "bayengage", amountMinor: 100_000 }] },
        { id: "team-ops", employeeId: "team-ops", monthlyCostMinor: 302_400, allocations: [{ productId: "bayengage", amountMinor: 136_080 }, { productId: "bayreviews", amountMinor: 166_320 }] },
        { id: "team-deliverability", employeeId: "team-deliverability", monthlyCostMinor: 211_500, allocations: [{ productId: "bayengage", amountMinor: 126_900 }, { productId: "bayreviews", amountMinor: 84_600 }] },
      ],
    });
    expect(summary.employeeCount).toBe(8);
    expect(summary.totalEmployeeCostMinor).toBe(613_900);
    expect(summary.allocatedEmployeeCostMinor).toBe(613_900);
    expect(summary.products.find((product) => product.productId === "bayengage")?.employeeCostMinor).toBe(362_980);
    expect(summary.products.find((product) => product.productId === "bayreviews")?.employeeCostMinor).toBe(250_920);
  });

  it("includes allocated marketing costs once in company and product expenses", () => {
    const allocations = prepareAllocation({
      amountMinor: 500_000,
      method: "percentage",
      rows: [
        { productId: "bayengage", percentBps: 5_000 },
        { productId: "bayrewards", percentBps: 3_000 },
        { productId: "inboxeagle", percentBps: 2_000 },
      ],
    });
    expect(allocations).toEqual([
      { productId: "bayengage", percentBps: 5_000, amountMinor: 250_000 },
      { productId: "bayrewards", percentBps: 3_000, amountMinor: 150_000 },
      { productId: "inboxeagle", percentBps: 2_000, amountMinor: 100_000 },
    ]);
    const summary = buildPeriodSummary({
      productIds: ["bayengage", "bayrewards", "inboxeagle"],
      activeProductCount: 3,
      accrueUnallocatedEmployees: false,
      revenues: [{ id: "rev", productId: "bayengage", amountMinor: 1_000_000, status: "posted" }],
      expenses: [{ id: "ops", categoryId: "operations", amountMinor: 40_000, status: "posted", allocations: [{ productId: "bayengage", amountMinor: 40_000 }] }],
      marketing: [
        { id: "mkt-direct", categoryId: "google-ads", amountMinor: 80_000, status: "posted", allocations: [{ productId: "bayengage", amountMinor: 80_000 }] },
        { id: "mkt-shared", categoryId: "agency-consulting", amountMinor: 500_000, status: "posted", allocations },
        { id: "mkt-void", categoryId: "seo", amountMinor: 9_999, status: "void", allocations: [{ productId: "bayrewards", amountMinor: 9_999 }] },
      ],
      infrastructure: [],
      employeeAllocations: [],
      employees: [],
    });
    expect(summary.otherExpenseMinor).toBe(40_000);
    expect(summary.marketingCostMinor).toBe(580_000);
    expect(summary.expenseMinor).toBe(620_000);
    expect(summary.netContributionMinor).toBe(380_000);
    expect(summary.products.find((product) => product.productId === "bayengage")?.marketingCostMinor).toBe(330_000);
    expect(summary.products.find((product) => product.productId === "bayrewards")?.marketingCostMinor).toBe(150_000);
    expect(summary.products.find((product) => product.productId === "inboxeagle")?.marketingCostMinor).toBe(100_000);
    expect(summary.products.reduce((sum, product) => sum + product.marketingCostMinor, 0)).toBe(580_000);
    expect(summary.reconciliationWarnings).toEqual([]);
    expect(productView(summary, "bayengage").marketingCostMinor).toBe(330_000);
    expect(productView(summary, "bayengage").expenseMinor).toBe(370_000);
  });

  it("includes allocated AI costs once in company and product expenses", () => {
    const allocations = prepareAllocation({
      amountMinor: 200_000,
      method: "percentage",
      rows: [
        { productId: "bayengage", percentBps: 5_000 },
        { productId: "bayrewards", percentBps: 5_000 },
      ],
    });
    const summary = buildPeriodSummary({
      productIds: ["bayengage", "bayrewards"],
      activeProductCount: 2,
      accrueUnallocatedEmployees: false,
      revenues: [{ id: "rev", productId: "bayengage", amountMinor: 1_000_000, status: "posted" }],
      expenses: [{ id: "ops", categoryId: "operations", amountMinor: 40_000, status: "posted", allocations: [{ productId: "bayengage", amountMinor: 40_000 }] }],
      marketing: [{ id: "mkt", categoryId: "google-ads", amountMinor: 80_000, status: "posted", allocations: [{ productId: "bayengage", amountMinor: 80_000 }] }],
      ai: [
        { id: "ai-shared", categoryId: "ai-api-usage", amountMinor: 200_000, status: "posted", allocations },
        { id: "ai-void", categoryId: "ai-consulting", amountMinor: 9_999, status: "void", allocations: [{ productId: "bayrewards", amountMinor: 9_999 }] },
      ],
      infrastructure: [],
      employeeAllocations: [],
      employees: [],
    });
    expect(summary.marketingCostMinor).toBe(80_000);
    expect(summary.aiCostMinor).toBe(200_000);
    expect(summary.expenseMinor).toBe(320_000);
    expect(summary.products.find((product) => product.productId === "bayengage")?.aiCostMinor).toBe(100_000);
    expect(summary.products.find((product) => product.productId === "bayrewards")?.aiCostMinor).toBe(100_000);
    expect(summary.products.reduce((sum, product) => sum + product.aiCostMinor, 0)).toBe(200_000);
    expect(productView(summary, "bayengage").aiCostMinor).toBe(100_000);
    expect(productView(summary, "bayengage").expenseMinor).toBe(220_000);
    expect(summary.reconciliationWarnings).toEqual([]);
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
