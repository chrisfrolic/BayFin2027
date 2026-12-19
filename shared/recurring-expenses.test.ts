import { describe, expect, it } from "vitest";
import { buildRecurringOccurrence, normalizeCostType, parseCostTypeLabel, periodsToGenerate, recurrenceAppliesToPeriod, recurringOccurrenceId } from "./recurring-expenses";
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
