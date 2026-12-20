import { describe, expect, it } from "vitest";
import { buildRecurringOccurrence, normalizeCostType, parseCostTypeLabel, periodsToGenerate, planRecurringFutureUpdate, recurrenceAppliesToPeriod, recurringOccurrenceId, seriesTemplateFromExpense } from "./recurring-expenses";
import type { ExpenseRecord } from "./types";

const stamp = "2026-12-16T00:00:00.000Z";

function source(overrides: Partial<ExpenseRecord> = {}): ExpenseRecord {
  return {
    id: "exp-tools",
    name: "Monthly tools",
    categoryId: "software",
    amountMinor: 25_000,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "Example Vendor",
    productId: "engage",
    productIds: ["engage"],
    description: "Tools",
    expenseType: "direct",
    allocationMethod: "direct",
    allocations: [{ productId: "engage", percentBps: 10_000, amountMinor: 25_000 }],
    allocationTotalMinor: 25_000,
    lineIds: ["exp-tools_engage"],
    notes: "",
    illustrative: false,
    createdBy: "admin",
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
    costType: "recurring",
    recurrenceStartMonth: "2026-12",
    recurrenceEndDate: "",
    recurrenceStatus: "active",
    recurringSourceId: "",
    ...overrides,
  };
}

describe("recurring expenses", () => {
  it("defaults missing cost types to one time", () => {
    expect(normalizeCostType(undefined)).toBe("one_time");
    expect(parseCostTypeLabel("")).toBe("one_time");
    expect(parseCostTypeLabel("One Time")).toBe("one_time");
    expect(parseCostTypeLabel("Recurring")).toBe("recurring");
  });

  it("plans later months without rewriting the start month", () => {
    expect(periodsToGenerate(source(), "2027-02")).toEqual(["2027-01", "2027-02"]);
    expect(periodsToGenerate(source({ recurrenceStartMonth: "2023-01", financialPeriod: "2023-01", transactionDate: "2023-01-08" }), "2026-12")).toHaveLength(47);
    expect(recurringOccurrenceId("exp-tools", "2027-01")).toBe("exp-tools_2027-01");
    const january = buildRecurringOccurrence(source(), "2027-01", "admin", stamp);
    expect(january.amountMinor).toBe(25_000);
    expect(january.allocations[0]?.amountMinor).toBe(25_000);
    expect(january.recurringSourceId).toBe("exp-tools");
    expect(january.financialPeriod).toBe("2027-01");
    expect(january.transactionDate).toBe("2027-01-08");
  });

  it("stops generation when paused, stopped, or past the end date", () => {
    expect(periodsToGenerate(source({ recurrenceStatus: "paused" }), "2027-02")).toEqual([]);
    expect(periodsToGenerate(source({ recurrenceStatus: "stopped" }), "2027-02")).toEqual([]);
    expect(recurrenceAppliesToPeriod(source({ recurrenceEndDate: "2027-01-08" }), "2027-01")).toBe(true);
    expect(periodsToGenerate(source({ recurrenceEndDate: "2027-01-08" }), "2027-03")).toEqual(["2027-01"]);
    expect(periodsToGenerate(source({ costType: "one_time" }), "2027-02")).toEqual([]);
  });

  it("resumes missing months after a stopped series is reactivated", () => {
    expect(periodsToGenerate(source({ recurrenceStatus: "stopped" }), "2027-02")).toEqual([]);
    const active = source({ recurrenceStatus: "active", recurrenceEndDate: "" });
    expect(periodsToGenerate(active, "2027-02")).toEqual(["2027-01", "2027-02"]);
    expect(periodsToGenerate(active, "2027-03", "2027-02")).toEqual(["2027-02", "2027-03"]);
    expect(periodsToGenerate(source({ recurrenceStatus: "active", recurrenceEndDate: "2027-01-31" }), "2027-03")).toEqual(["2027-01"]);
    expect(periodsToGenerate(source({ recurrenceStatus: "active", recurrenceEndDate: "" }), "2027-03")).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(periodsToGenerate(source({ recurrenceStatus: "active", recurrenceResumeMonth: "2027-02" }), "2027-03")).toEqual(["2027-02", "2027-03"]);
  });

  it("builds the future series from the edited month rather than a stale template", () => {
    const stale = source({
      series: {
        name: "Monthly tools",
        categoryId: "software",
        amountMinor: 25_000,
        currency: "USD",
        vendor: "Example Vendor",
        description: "Tools",
        notes: "",
        expenseType: "direct",
        allocationMethod: "direct",
        allocations: [{ productId: "engage", percentBps: 10_000, amountMinor: 25_000 }],
        transactionDay: 8,
      },
    });
    const edited = {
      ...buildRecurringOccurrence(stale, "2027-01", "admin", stamp),
      amountMinor: 40_000,
      vendor: "New Vendor",
      categoryId: "rent",
      allocations: [{ productId: "engage", percentBps: 10_000, amountMinor: 40_000 }],
    };
    expect(seriesTemplateFromExpense(edited).amountMinor).toBe(40_000);
    const plan = planRecurringFutureUpdate(stale, edited, [edited, buildRecurringOccurrence(stale, "2027-02", "admin", stamp)], "2027-03", "admin", stamp);
    expect(plan.template.amountMinor).toBe(40_000);
    expect(plan.template.vendor).toBe("New Vendor");
    expect(plan.template.categoryId).toBe("rent");
    expect(plan.updateSourceRecord).toBe(false);
    expect(plan.occurrenceWrites.map((item) => item.financialPeriod)).toEqual(["2027-01", "2027-02"]);
    expect(plan.occurrenceWrites.every((item) => item.amountMinor === 40_000 && item.vendor === "New Vendor")).toBe(true);
    expect(plan.createPeriods).toEqual(["2027-03"]);
  });

  it("updates future allocations and leaves earlier months unchanged", () => {
    const january = buildRecurringOccurrence(source(), "2027-01", "admin", stamp);
    const february = buildRecurringOccurrence(source(), "2027-02", "admin", stamp);
    const edited = {
      ...january,
      expenseType: "shared" as const,
      allocationMethod: "percentage" as const,
      productId: null,
      allocations: [
        { productId: "engage", percentBps: 6_000, amountMinor: 15_000 },
        { productId: "rewards", percentBps: 4_000, amountMinor: 10_000 },
      ],
    };
    const plan = planRecurringFutureUpdate(source(), edited, [january, february], "2027-02", "admin", stamp);
    expect(plan.occurrenceWrites).toHaveLength(2);
    expect(plan.occurrenceWrites[0]?.allocations).toEqual(edited.allocations);
    expect(plan.occurrenceWrites[1]?.productIds).toEqual(["engage", "rewards"]);
    expect(source().amountMinor).toBe(25_000);
    expect(plan.updateSourceRecord).toBe(false);
  });

  it("voids months after a shortened end date and skips months before a later start", () => {
    const january = buildRecurringOccurrence(source(), "2027-01", "admin", stamp);
    const february = buildRecurringOccurrence(source(), "2027-02", "admin", stamp);
    const march = buildRecurringOccurrence(source(), "2027-03", "admin", stamp);
    const shortened = planRecurringFutureUpdate(source(), { ...source(), recurrenceEndDate: "2027-01-31" }, [january, february, march], "2027-03", "admin", stamp);
    expect(shortened.occurrenceWrites.map((item) => item.financialPeriod)).toEqual(["2027-01"]);
    expect(shortened.occurrenceVoids.map((item) => item.financialPeriod).sort()).toEqual(["2027-02", "2027-03"]);
    const laterStart = planRecurringFutureUpdate(source(), { ...source(), recurrenceStartMonth: "2027-02" }, [january, february], "2027-02", "admin", stamp);
    expect(laterStart.occurrenceVoids.map((item) => item.financialPeriod)).toEqual(["2027-01"]);
    expect(laterStart.occurrenceWrites.map((item) => item.financialPeriod)).toEqual(["2027-02"]);
  });

  it("does not create months while paused and does not duplicate an existing period", () => {
    const january = buildRecurringOccurrence(source(), "2027-01", "admin", stamp);
    const paused = planRecurringFutureUpdate(source(), { ...source(), recurrenceStatus: "paused" }, [january], "2027-03", "admin", stamp);
    expect(paused.createPeriods).toEqual([]);
    expect(paused.occurrenceWrites.map((item) => item.financialPeriod)).toEqual(["2027-01"]);
    const duplicate = { ...january, id: "legacy-january" };
    const plan = planRecurringFutureUpdate(source(), source(), [january, duplicate], "2027-01", "admin", stamp);
    expect(plan.createPeriods).toEqual([]);
    expect(plan.occurrenceWrites.map((item) => item.id)).toEqual(["exp-tools_2027-01"]);
    expect(plan.occurrenceVoids.map((item) => item.id)).toEqual(["legacy-january"]);
  });

  it("generates a start month that moved earlier without rewriting the source month", () => {
    expect(periodsToGenerate(source({ recurrenceStartMonth: "2026-11" }), "2026-12")).toEqual(["2026-11"]);
    const plan = planRecurringFutureUpdate(source(), { ...source(), recurrenceStartMonth: "2026-11" }, [], "2026-12", "admin", stamp);
    expect(plan.createPeriods).toEqual([]);
    expect(plan.updateSourceRecord).toBe(true);
    expect(plan.nextSource.recurrenceStartMonth).toBe("2026-11");
  });

  it("preserves shared allocation percentages on generated months", () => {
    const shared = source({
      expenseType: "shared",
      allocationMethod: "percentage",
      productId: null,
      productIds: ["engage", "rewards"],
      allocations: [
        { productId: "engage", percentBps: 6_000, amountMinor: 15_000 },
        { productId: "rewards", percentBps: 4_000, amountMinor: 10_000 },
      ],
    });
    const generated = buildRecurringOccurrence(shared, "2027-01", "finance", stamp);
    expect(generated.allocations).toEqual(shared.allocations);
    expect(generated.currency).toBe("USD");
    expect(generated.vendor).toBe("Example Vendor");
  });
});
