import { describe, expect, it } from "vitest";
import {
  CATEGORY_IN_USE_MESSAGE,
  categoryNameTaken,
  categoryRecordCollections,
  categorySelectable,
  categorySeriesCollections,
  isCategoryKind,
} from "./categories";

describe("category helpers", () => {
  it("recognizes the Settings category collections", () => {
    expect(isCategoryKind("revenue_categories")).toBe(true);
    expect(isCategoryKind("expense_categories")).toBe(true);
    expect(isCategoryKind("marketing_categories")).toBe(true);
    expect(isCategoryKind("infrastructure_categories")).toBe(true);
    expect(isCategoryKind("ai_categories")).toBe(true);
    expect(isCategoryKind("infrastructure")).toBe(false);
  });

  it("checks every financial collection that can keep a historical category reference", () => {
    expect(categoryRecordCollections("revenue_categories")).toEqual(["revenue"]);
    expect(categoryRecordCollections("expense_categories")).toEqual(["expenses", "expense_lines"]);
    expect(categoryRecordCollections("marketing_categories")).toEqual(["marketing_costs", "marketing_cost_lines"]);
    expect(categoryRecordCollections("infrastructure_categories")).toEqual(["infrastructure_costs", "infrastructure_lines"]);
    expect(categoryRecordCollections("ai_categories")).toEqual(["ai_costs", "ai_cost_lines"]);
    expect(categorySeriesCollections("expense_categories")).toEqual(["expenses"]);
    expect(categorySeriesCollections("marketing_categories")).toEqual(["marketing_costs"]);
    expect(categorySeriesCollections("ai_categories")).toEqual(["ai_costs"]);
    expect(categorySeriesCollections("revenue_categories")).toEqual([]);
  });

  it("treats category names as duplicates regardless of case or surrounding space", () => {
    const categories = [{ id: "software", name: "Software" }, { id: "rent", name: "Rent" }];
    expect(categoryNameTaken(categories, " software ")).toBe(true);
    expect(categoryNameTaken(categories, "Software", "software")).toBe(false);
    expect(categoryNameTaken(categories, "Travel")).toBe(false);
  });

  it("allows a disabled category only when an existing record already uses it", () => {
    expect(categorySelectable({ id: "software", active: true }, "software")).toBe(true);
    expect(categorySelectable({ id: "software", active: false }, "software")).toBe(false);
    expect(categorySelectable({ id: "software", active: false }, "software", "software")).toBe(true);
    expect(categorySelectable(undefined, "missing")).toBe(false);
    expect(CATEGORY_IN_USE_MESSAGE).toContain("cannot be deleted");
  });
});
