import { describe, expect, it } from "vitest";
import type { UserProfile } from "@shared/types";
import { accessScopeKey, canAccessEmployeeCosts, canAccessInfrastructureCosts, canAccessOperationsModules, canCustomizeSidebar, canManageAccess, canManageCategories, canViewAllocationPercent, canViewCommonHeadcount, canViewCompanyInfrastructure, canViewInfrastructureProduct, canViewProductEmployeeShares, canWriteAssignedFinancials, canWriteInfrastructure, employeeCostSummaryScope, employeeShareProductIds, hasCompanyAccess, infrastructureLineProductIds, ownsAssignedProducts } from "./permissions";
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
    expect(employeeShareProductIds(profile("viewer", ["inboxeagle"]), "inboxeagle")).toEqual([]);
    expect(employeeCostSummaryScope(profile("product_head", ["bayrewards"]), "bayrewards")).toBe("product");
    expect(employeeShareProductIds(profile("product_head", ["bayrewards"]), "bayrewards")).toEqual(["bayrewards"]);
    expect(employeeShareProductIds(profile("product_head", ["bayrewards"]), "all")).toEqual(["bayrewards"]);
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
    expect(canWriteAssignedFinancials(profile("hr_finance", []))).toBe(true);
    expect(canWriteAssignedFinancials(profile("viewer", ["inboxeagle"]))).toBe(false);
    expect(canWriteInfrastructure(profile("admin", []))).toBe(true);
    expect(canWriteInfrastructure(profile("hr_finance", []))).toBe(true);
    expect(canWriteInfrastructure(profile("product_head", ["inboxeagle"]))).toBe(true);
    expect(canWriteInfrastructure(profile("product_head", []))).toBe(false);
    expect(canWriteInfrastructure(profile("viewer", ["inboxeagle"]))).toBe(false);
    expect(ownsAssignedProducts(profile("product_head", ["inboxeagle"]), ["inboxeagle"])).toBe(true);
    expect(ownsAssignedProducts(profile("product_head", ["inboxeagle"]), ["bayengage"])).toBe(false);
    expect(ownsAssignedProducts(profile("product_head", ["inboxeagle"]), ["inboxeagle", "bayengage"])).toBe(false);
  });

  it("keeps Products on Admin and HR only", () => {
    expect(canAccessOperationsModules("admin")).toBe(true);
    expect(canAccessOperationsModules("hr_finance")).toBe(true);
    expect(canAccessOperationsModules("product_head")).toBe(false);
    expect(canAccessOperationsModules("viewer")).toBe(false);
  });

  it("lets every role open Infrastructure Costs within the allowed product scope", () => {
    expect(canAccessInfrastructureCosts("admin")).toBe(true);
    expect(canAccessInfrastructureCosts("hr_finance")).toBe(true);
    expect(canAccessInfrastructureCosts("product_head")).toBe(true);
    expect(canAccessInfrastructureCosts("product_manager")).toBe(true);
    expect(canAccessInfrastructureCosts("viewer")).toBe(true);
    expect(canViewCompanyInfrastructure("admin")).toBe(true);
    expect(canViewCompanyInfrastructure("hr_finance")).toBe(true);
    expect(canViewCompanyInfrastructure("product_head")).toBe(false);
    expect(canViewCompanyInfrastructure("viewer")).toBe(false);
    expect(infrastructureLineProductIds(profile("admin", [], true), "all")).toEqual([]);
    expect(infrastructureLineProductIds(profile("hr_finance", [], true), "inboxeagle")).toEqual(["inboxeagle"]);
    expect(infrastructureLineProductIds(profile("product_head", ["inboxeagle"]), "all")).toEqual(["inboxeagle"]);
    expect(infrastructureLineProductIds(profile("product_head", ["inboxeagle"]), "bayengage")).toEqual([]);
    expect(infrastructureLineProductIds(profile("viewer", ["inboxeagle"]), "inboxeagle")).toEqual(["inboxeagle"]);
    expect(infrastructureLineProductIds(profile("viewer", ["inboxeagle"]), "bayrewards")).toEqual([]);
    expect(infrastructureLineProductIds(profile("viewer", [], true), "all", ["inboxeagle", "bayengage"])).toEqual([]);
    expect(infrastructureLineProductIds(profile("product_head", ["inboxeagle"], true), "all", ["inboxeagle", "bayengage"])).toEqual(["inboxeagle"]);
    expect(hasCompanyAccess(profile("admin", [], true))).toBe(true);
    expect(hasCompanyAccess(profile("hr_finance", [], true))).toBe(true);
    expect(hasCompanyAccess(profile("product_head", ["inboxeagle"], true))).toBe(false);
    expect(hasCompanyAccess(profile("viewer", ["inboxeagle"], true))).toBe(false);
    expect(accessScopeKey(profile("product_head", ["bayengage", "inboxeagle"]))).toBe("product_head|product_head|bayengage,inboxeagle");
    expect(canViewInfrastructureProduct(profile("product_head", ["inboxeagle"]), "inboxeagle")).toBe(true);
    expect(canViewInfrastructureProduct(profile("product_head", ["inboxeagle"]), "bayengage")).toBe(false);
    expect(canViewInfrastructureProduct(profile("viewer", ["inboxeagle"]), "bayrewards")).toBe(false);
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
    expect(canViewProductEmployeeShares(profile("viewer", ["inboxeagle"]), "inboxeagle")).toBe(false);
    expect(canViewProductEmployeeShares(profile("viewer", ["inboxeagle"]), "bayrewards")).toBe(false);
    expect(canViewProductEmployeeShares(profile("viewer", [], true), "cuezoe")).toBe(false);
    expect(canViewProductEmployeeShares(profile("viewer", ["cuezoe"], true), "cuezoe")).toBe(false);
    expect(canViewProductEmployeeShares(profile("viewer", ["inboxeagle"]), "all")).toBe(false);
  });

  it("keeps allocation percentages with Admin and HR / Finance", () => {
    expect(canViewAllocationPercent("admin")).toBe(true);
    expect(canViewAllocationPercent("hr_finance")).toBe(true);
    expect(canViewAllocationPercent("product_head")).toBe(false);
    expect(canViewAllocationPercent("viewer")).toBe(false);
  });

  it("keeps category management with Admin", () => {
    expect(canManageCategories("admin")).toBe(true);
    expect(canManageAccess("admin")).toBe(true);
    expect(canManageCategories("hr_finance")).toBe(false);
    expect(canManageCategories("product_head")).toBe(false);
    expect(canManageCategories("viewer")).toBe(false);
  });

  it("lets only Admin customize the global sidebar order", () => {
    expect(canCustomizeSidebar("admin")).toBe(true);
    expect(canCustomizeSidebar("hr_finance")).toBe(false);
    expect(canCustomizeSidebar("product_head")).toBe(false);
    expect(canCustomizeSidebar("viewer")).toBe(false);
  });
});
