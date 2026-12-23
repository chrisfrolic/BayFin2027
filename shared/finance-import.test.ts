import { describe, expect, it } from "vitest";
import { expenseImportKey, parseExpenseImportRows, parseMarketingImportRows, parseRevenueImportRows, revenueImportKey } from "./finance-import";
import { defaultMarketingCategories } from "./marketing";
import type { Category, Product } from "./types";

const stamp = "2026-12-16T00:00:00.000Z";
const products: Product[] = [
  { id: "engage", name: "BayEngage", code: "TGB-02", description: "", status: "active", logoUrl: "", manager: "", launchDate: "", website: "", archived: false, illustrative: false, createdAt: stamp, updatedAt: stamp, createdBy: "admin" },
  { id: "rewards", name: "BayRewards", code: "TGB-03", description: "", status: "active", logoUrl: "", manager: "", launchDate: "", website: "", archived: false, illustrative: false, createdAt: stamp, updatedAt: stamp, createdBy: "admin" },
];
const revenueCategories: Category[] = [{ id: "subs", name: "Subscriptions", slug: "subscriptions", sortOrder: 1, active: true, createdAt: stamp }];
const expenseCategories: Category[] = [{ id: "software", name: "Software", slug: "software", sortOrder: 1, active: true, createdAt: stamp }];
const filters = { period: "2026-12", currency: "USD", productId: "all" };

describe("revenue and expense import", () => {
  it("parses a revenue row and rejects invalid products, months, and amounts", () => {
    const parsed = parseRevenueImportRows([
      { Date: "2026-12-05", Product: "BayEngage", "Revenue Category": "Subscriptions", Amount: "1200", Currency: "USD" },
      { Date: "2026-11-05", Product: "BayEngage", "Revenue Category": "Subscriptions", Amount: "10", Currency: "USD" },
      { Date: "2026-12-05", Product: "Missing", "Revenue Category": "Subscriptions", Amount: "10", Currency: "USD" },
    ], products, revenueCategories, filters);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]?.amountMinor).toBe(120_000);
    expect(parsed.errors).toEqual([
      "Row 3: Month must match the selected period 2026-12.",
      "Row 4: Unknown product \"Missing\".",
    ]);
  });

  it("supports blank optional revenue fields, refunds, and another currency", () => {
    const parsed = parseRevenueImportRows([
      { Month: "2026-12", Product: "TGB-03", Category: "subscriptions", Amount: "-25.50", Currency: "EUR" },
    ], products, revenueCategories, filters);
    expect(parsed.errors).toEqual([]);
    expect(parsed.records[0]).toMatchObject({ productId: "rewards", amountMinor: -2550, currency: "EUR", description: "", referenceNumber: "", transactionDate: "2026-12-01" });
  });

  it("imports direct and multi-product expenses and respects the product filter", () => {
    const parsed = parseExpenseImportRows([
      { Date: "08/12/2026", Product: "BayEngage", "Expense Category": "Software", Amount: "250", Currency: "USD", Vendor: "Tools" },
      { Date: "2026-12-09", Allocations: "BayEngage 60%; BayRewards 40%", "Expense Category": "Software", Description: "Shared platform", Amount: "100", Currency: "INR" },
    ], products, expenseCategories, filters);
    expect(parsed.errors).toEqual([]);
    expect(parsed.records[0]?.allocations).toEqual([{ productId: "engage", percentBps: 10_000, amountMinor: 25_000 }]);
    expect(parsed.records[0]?.costType).toBe("one_time");
    expect(parsed.records[1]?.allocations.map((slice) => slice.amountMinor)).toEqual([6_000, 4_000]);
    const recurring = parseExpenseImportRows([
      { Date: "2026-12-08", Product: "BayEngage", "Expense Category": "Software", Amount: "250", Currency: "USD", Vendor: "Tools", "Cost Type": "Recurring", "Recurrence End Date": "2027-03-31" },
    ], products, expenseCategories, filters);
    expect(recurring.errors).toEqual([]);
    expect(recurring.records[0]).toMatchObject({ costType: "recurring", recurrenceStartMonth: "2026-12", recurrenceEndDate: "2027-03-31", recurrenceStatus: "active" });
    const filtered = parseExpenseImportRows([
      { Date: "2026-12-09", Product: "BayRewards", "Expense Category": "Software", Amount: "10", Currency: "USD", Description: "Rewards only" },
    ], products, expenseCategories, { ...filters, productId: "engage" });
    expect(filtered.errors[0]).toMatch(/selected product filter/);
  });

  it("rejects missing mandatory fields and unsupported currencies", () => {
    const revenue = parseRevenueImportRows([
      { Date: "2026-12-05", Product: "BayEngage", Amount: "10", Currency: "USD" },
      { Date: "2026-12-05", Product: "BayEngage", "Revenue Category": "Subscriptions", Amount: "10", Currency: "JPY" },
    ], products, revenueCategories, filters);
    expect(revenue.records).toHaveLength(0);
    expect(revenue.errors[0]).toMatch(/Unknown category/);
    expect(revenue.errors[1]).toMatch(/Currency must be a supported/);
    const expenses = parseExpenseImportRows([
      { Date: "2026-12-08", Product: "BayEngage", "Expense Category": "Software", Amount: "", Currency: "USD" },
    ], products, expenseCategories, filters);
    expect(expenses.errors[0]).toMatch(/Amount|amount/);
  });

  it("builds stable duplicate keys", () => {
    expect(revenueImportKey({ productId: "engage", categoryId: "subs", transactionDate: "2026-12-05", amountMinor: 120000, currency: "USD", description: "Sale", referenceNumber: "A1", status: "posted" }))
      .toBe(revenueImportKey({ productId: "engage", categoryId: "subs", transactionDate: "2026-12-05", amountMinor: 120000, currency: "USD", description: "Sale", referenceNumber: "A1", status: "posted" }));
    expect(expenseImportKey({ name: "Tools", categoryId: "software", transactionDate: "2026-12-08", amountMinor: 25000, currency: "USD", vendor: "Acme", productIds: ["rewards", "engage"], status: "posted" }))
      .toBe(expenseImportKey({ name: "Tools", categoryId: "software", transactionDate: "2026-12-08", amountMinor: 25000, currency: "USD", vendor: "Acme", productIds: ["engage", "rewards"], status: "posted" }));
  });

  it("imports direct and shared marketing costs", () => {
    const parsed = parseMarketingImportRows([
      { Date: "2026-12-08", Product: "BayEngage", "Marketing Category": "Google Ads", Channel: "Google", Campaign: "Search", Amount: "2500", Currency: "USD", Vendor: "Google" },
      { Date: "2026-12-09", Allocations: "BayEngage 50%; BayRewards 50%", "Marketing Category": "SEO", Channel: "Organic Search", Description: "Shared SEO", Amount: "1000", Currency: "USD", "Cost Type": "Recurring" },
    ], products, defaultMarketingCategories(), filters);
    expect(parsed.errors).toEqual([]);
    expect(parsed.records[0]).toMatchObject({ expenseType: "direct", channel: "google", campaignName: "Search", amountMinor: 250_000 });
    expect(parsed.records[1]?.allocations.map((slice) => slice.amountMinor)).toEqual([50_000, 50_000]);
    expect(parsed.records[1]?.costType).toBe("recurring");
  });
});
