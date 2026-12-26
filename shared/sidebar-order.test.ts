import { describe, expect, it } from "vitest";
import { DEFAULT_SIDEBAR_ORDER, isCompleteSidebarOrder, moveSidebarModule, orderSidebarModules, sanitizeSidebarOrder } from "./sidebar-order";

describe("global sidebar order", () => {
  it("uses the current default module sequence when no custom order exists", () => {
    expect(sanitizeSidebarOrder(undefined)).toEqual(DEFAULT_SIDEBAR_ORDER);
    expect(sanitizeSidebarOrder([])).toEqual(DEFAULT_SIDEBAR_ORDER);
  });

  it("drops unknown or duplicate IDs and restores any missing approved modules", () => {
    expect(sanitizeSidebarOrder(["revenue", "hacked", "overview", "revenue", "settings"])).toEqual([
      "revenue",
      "overview",
      "settings",
      "workspace",
      "products",
      "expenses",
      "marketing-costs",
      "employees",
      "infrastructure",
      "reports",
    ]);
  });

  it("accepts only a complete permutation of approved module IDs", () => {
    expect(isCompleteSidebarOrder(DEFAULT_SIDEBAR_ORDER)).toBe(true);
    expect(isCompleteSidebarOrder(["overview", "revenue"])).toBe(false);
    expect(isCompleteSidebarOrder([...DEFAULT_SIDEBAR_ORDER.slice(0, 9), "payroll"])).toBe(false);
    expect(isCompleteSidebarOrder([...DEFAULT_SIDEBAR_ORDER.slice(0, 9), "overview"])).toBe(false);
  });

  it("keeps hidden modules out of a role view while preserving relative global order", () => {
    const visible = [
      { id: "overview" as const, label: "Overview" },
      { id: "revenue" as const, label: "Revenue" },
      { id: "expenses" as const, label: "Expenses" },
      { id: "marketing-costs" as const, label: "Marketing Costs" },
      { id: "employees" as const, label: "Employee Costs" },
      { id: "infrastructure" as const, label: "Infrastructure Costs" },
      { id: "workspace" as const, label: "Product Workspace" },
      { id: "reports" as const, label: "Reports" },
    ];
    const globalOrder = [
      "overview",
      "revenue",
      "products",
      "expenses",
      "marketing-costs",
      "employees",
      "infrastructure",
      "workspace",
      "reports",
      "settings",
    ];
    expect(orderSidebarModules(visible, globalOrder).map((item) => item.id)).toEqual([
      "overview",
      "revenue",
      "expenses",
      "marketing-costs",
      "employees",
      "infrastructure",
      "workspace",
      "reports",
    ]);
  });

  it("moves a module to the drop target without changing the approved set", () => {
    expect(moveSidebarModule(DEFAULT_SIDEBAR_ORDER, "settings", "overview")).toEqual([
      "settings",
      "overview",
      "workspace",
      "products",
      "revenue",
      "expenses",
      "marketing-costs",
      "employees",
      "infrastructure",
      "reports",
    ]);
  });
});
