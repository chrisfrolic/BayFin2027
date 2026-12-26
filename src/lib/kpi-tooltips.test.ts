import { describe, expect, it } from "vitest";
import { aiKpiTooltips, expenseKpiTooltips, infrastructureKpiTooltips, marketingKpiTooltips, overviewKpiScope, overviewKpiTooltips, workspaceKpiTooltips } from "./kpi-tooltips";

describe("KPI tooltip copy", () => {
  it("uses the live Overview operating-expense formula", () => {
    expect(overviewKpiTooltips("company").operating).toBe("Infrastructure costs + Marketing costs + AI costs + Other expenses");
  });

  it("keeps total expenses aligned with employee, infrastructure, marketing, and other costs", () => {
    expect(overviewKpiTooltips("product").expenses).toBe(
      "Employee costs + Infrastructure costs + Marketing costs + AI costs + Other expenses",
    );
    expect(workspaceKpiTooltips.expenses).toBe(
      "Employee cost allocation + Infrastructure costs + Marketing costs + AI costs + Other expenses",
    );
  });

  it("scopes Overview formulas to company, assigned, or product views", () => {
    expect(overviewKpiScope(true, "all")).toBe("company");
    expect(overviewKpiScope(false, "all")).toBe("assigned");
    expect(overviewKpiScope(true, "bayengage")).toBe("product");
    expect(overviewKpiTooltips("product").revenue).toContain("selected product");
    expect(overviewKpiTooltips("company").employees).toContain("Unallocated employee cost");
  });

  it("describes Marketing Costs dashboard cards", () => {
    expect(workspaceKpiTooltips.marketing).toBe("Allocated marketing costs");
    expect(marketingKpiTooltips.total).toBe("Posted marketing costs for the selected month");
    expect(marketingKpiTooltips.growth).toContain("Previous month marketing spend");
  });

  it("describes AI Costs dashboard cards", () => {
    expect(workspaceKpiTooltips.ai).toBe("Allocated AI costs");
    expect(aiKpiTooltips.total).toBe("Posted AI costs for the selected month");
    expect(aiKpiTooltips.growth).toContain("Previous month AI costs");
  });

  it("describes Expenses and Infrastructure Costs dashboard cards", () => {
    expect(expenseKpiTooltips.total).toBe("Posted expenses for the selected month");
    expect(expenseKpiTooltips.growth).toContain("Previous month expenses");
    expect(infrastructureKpiTooltips.total).toBe("Posted infrastructure costs for the selected month");
    expect(infrastructureKpiTooltips.recurring).toContain("not recorded as recurring");
  });
});
