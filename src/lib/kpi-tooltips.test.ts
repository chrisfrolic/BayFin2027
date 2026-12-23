import { describe, expect, it } from "vitest";
import { overviewKpiScope, overviewKpiTooltips, workspaceKpiTooltips } from "./kpi-tooltips";

describe("KPI tooltip copy", () => {
  it("uses the live Overview operating-expense formula", () => {
    expect(overviewKpiTooltips("company").operating).toBe("Infrastructure costs + Other expenses");
  });

  it("keeps total expenses aligned with employee, infrastructure, and other costs", () => {
    expect(overviewKpiTooltips("product").expenses).toBe(
      "Employee costs + Infrastructure costs + Other expenses",
    );
    expect(workspaceKpiTooltips.expenses).toBe(
      "Employee cost allocation + Infrastructure costs + Other expenses",
    );
  });

  it("scopes Overview formulas to company, assigned, or product views", () => {
    expect(overviewKpiScope(true, "all")).toBe("company");
    expect(overviewKpiScope(false, "all")).toBe("assigned");
    expect(overviewKpiScope(true, "bayengage")).toBe("product");
    expect(overviewKpiTooltips("product").revenue).toContain("selected product");
    expect(overviewKpiTooltips("company").employees).toContain("Unallocated employee cost");
  });
});
