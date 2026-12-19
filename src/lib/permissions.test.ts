import { describe, expect, it } from "vitest";
import type { UserProfile } from "@shared/types";
import { canAccessEmployeeCosts, canAccessOperationsModules, canViewCommonHeadcount, canViewProductEmployeeShares, canWriteAssignedFinancials, employeeCostSummaryScope, employeeShareProductIds, ownsAssignedProducts } from "./permissions";
import { normalizeRole } from "@shared/types";

function profile(role: UserProfile["role"], productIds: string[], companyAccess = false): UserProfile {
  return {
    id: role,
    email: `${role}@example.com`,
    displayName: role,
    role,
    productIds,
    companyAccess,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
}

describe("employee cost summary scope", () => {
  it("keeps company payroll totals on the admin all-products view", () => {
    expect(employeeCostSummaryScope(profile("admin", [], true), "all")).toBe("company");
    expect(employeeCostSummaryScope(profile("hr_finance", [], true), "all")).toBe("company");
  });

  it("limits admin and product teams to the selected product shares", () => {
    expect(employeeCostSummaryScope(profile("admin", [], true), "inboxeagle")).toBe("product");
    expect(employeeShareProductIds(profile("admin", [], true), "inboxeagle")).toEqual(["inboxeagle"]);
    expect(employeeCostSummaryScope(profile("viewer", ["inboxeagle"]), "inboxeagle")).toBe("product");
    expect(employeeShareProductIds(profile("viewer", ["inboxeagle"]), "inboxeagle")).toEqual(["inboxeagle"]);
    expect(employeeCostSummaryScope(profile("product_head", ["bayrewards"]), "bayrewards")).toBe("product");
  });

  it("hides other products and company payroll from product teams", () => {
    expect(employeeCostSummaryScope(profile("viewer", ["inboxeagle"]), "bayrewards")).toBe("hidden");
    expect(employeeShareProductIds(profile("viewer", ["inboxeagle"]), "bayrewards")).toEqual([]);
    expect(employeeCostSummaryScope(profile("viewer", [], true), "all")).toBe("hidden");
    expect(employeeCostSummaryScope(profile("viewer", []), "all")).toBe("hidden");
  });

  it("maps Product Manager to Product Head and limits writes to assigned products", () => {
    expect(normalizeRole("product_manager")).toBe("product_head");
    expect(canWriteAssignedFinancials(profile("product_head", ["inboxeagle"]))).toBe(true);
    expect(canWriteAssignedFinancials(profile("viewer", ["inboxeagle"]))).toBe(false);
    expect(ownsAssignedProducts(profile("product_head", ["inboxeagle"]), ["inboxeagle"])).toBe(true);
    expect(ownsAssignedProducts(profile("product_head", ["inboxeagle"]), ["bayengage"])).toBe(false);
    expect(ownsAssignedProducts(profile("product_head", ["inboxeagle"]), ["inboxeagle", "bayengage"])).toBe(false);
  });

  it("keeps Products and Infrastructure Costs on Admin and HR only", () => {
    expect(canAccessOperationsModules("admin")).toBe(true);
    expect(canAccessOperationsModules("hr_finance")).toBe(true);
    expect(canAccessOperationsModules("product_head")).toBe(false);
    expect(canAccessOperationsModules("viewer")).toBe(false);
  });

  it("shows Common team headcount only to Admin and HR / Finance", () => {
    expect(canViewCommonHeadcount("admin")).toBe(true);
    expect(canViewCommonHeadcount("hr_finance")).toBe(true);
    expect(canViewCommonHeadcount("product_head")).toBe(false);
    expect(canViewCommonHeadcount("product_manager")).toBe(false);
    expect(canViewCommonHeadcount("viewer")).toBe(false);
  });

  it("lets every role open Employee Costs", () => {
    expect(canAccessEmployeeCosts("admin")).toBe(true);
    expect(canAccessEmployeeCosts("hr_finance")).toBe(true);
    expect(canAccessEmployeeCosts("product_head")).toBe(true);
    expect(canAccessEmployeeCosts("product_manager")).toBe(true);
    expect(canAccessEmployeeCosts("viewer")).toBe(true);
  });

  it("lets each role read product employee shares only for products they can open", () => {
    expect(canViewProductEmployeeShares(profile("admin", [], true), "inboxeagle")).toBe(true);
    expect(canViewProductEmployeeShares(profile("hr_finance", [], true), "bayengage")).toBe(true);
    expect(canViewProductEmployeeShares(profile("product_head", ["inboxeagle"]), "inboxeagle")).toBe(true);
    expect(canViewProductEmployeeShares(profile("product_head", ["inboxeagle"]), "bayengage")).toBe(false);
    expect(canViewProductEmployeeShares(profile("viewer", ["inboxeagle"]), "inboxeagle")).toBe(true);
    expect(canViewProductEmployeeShares(profile("viewer", ["inboxeagle"]), "bayrewards")).toBe(false);
    expect(canViewProductEmployeeShares(profile("viewer", [], true), "cuezoe")).toBe(true);
    expect(canViewProductEmployeeShares(profile("viewer", ["inboxeagle"]), "all")).toBe(false);
  });
});
