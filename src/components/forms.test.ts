import { describe, expect, it } from "vitest";
import { rowsToAllocation } from "./forms";

describe("rowsToAllocation", () => {
  it("rejects a shared allocation with no selected product", () => {
    expect(() =>
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "percentage",
        rows: [{ productId: "", percent: "", amount: "" }],
        revenueWeights: [],
      }),
    ).toThrow(/at least one product/);
  });

  it("allows a company expense to stay unallocated", () => {
    expect(
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "company",
        method: "percentage",
        rows: [{ productId: "", percent: "", amount: "" }],
        revenueWeights: [],
      }),
    ).toEqual([]);
  });

  it("rejects a selected product that is missing a percentage", () => {
    expect(() =>
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "percentage",
        rows: [
          { productId: "bayengage", percent: "100", amount: "" },
          { productId: "inboxeagle", percent: "", amount: "" },
        ],
        revenueWeights: [],
      }),
    ).toThrow(/every selected product/);
  });

  it("assigns 100% when a single selected product has no percentage yet", () => {
    expect(
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "percentage",
        rows: [{ productId: "inboxeagle", percent: "", amount: "" }],
        revenueWeights: [],
      }),
    ).toEqual([{ productId: "inboxeagle", percentBps: 10_000, amountMinor: 10_000 }]);
  });

  it("does not treat a single 50% row as a complete allocation", () => {
    expect(() =>
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "percentage",
        rows: [{ productId: "inboxeagle", percent: "50", amount: "" }],
        revenueWeights: [],
      }),
    ).toThrow(/100%/);
  });

  it("keeps unchanged percentage allocations when saving an edit", () => {
    expect(
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "percentage",
        rows: [
          { productId: "bayengage", percent: "60.00", amount: "60.00" },
          { productId: "inboxeagle", percent: "40.00", amount: "40.00" },
        ],
        revenueWeights: [],
      }),
    ).toEqual([
      { productId: "bayengage", percentBps: 6000, amountMinor: 6000 },
      { productId: "inboxeagle", percentBps: 4000, amountMinor: 4000 },
    ]);
  });

  it("rejects duplicate products and manual totals that do not match", () => {
    expect(() =>
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "equal",
        rows: [
          { productId: "bayengage", percent: "", amount: "" },
          { productId: "bayengage", percent: "", amount: "" },
        ],
        revenueWeights: [],
      }),
    ).toThrow(/once/);
    expect(() =>
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "manual",
        rows: [
          { productId: "bayengage", percent: "", amount: "40.00" },
          { productId: "inboxeagle", percent: "", amount: "40.00" },
        ],
        revenueWeights: [],
      }),
    ).toThrow(/equal the expense amount/);
  });

  it("rejects a blank manual amount instead of treating it as zero", () => {
    expect(() =>
      rowsToAllocation({
        amountMinor: 10_000,
        expenseType: "shared",
        method: "manual",
        rows: [
          { productId: "bayengage", percent: "", amount: "100.00" },
          { productId: "inboxeagle", percent: "", amount: "" },
        ],
        revenueWeights: [],
      }),
    ).toThrow(/allocated amount for each product/);
  });
});
