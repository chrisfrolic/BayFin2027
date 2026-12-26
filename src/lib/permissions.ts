import { normalizeRole, type Role, type UserProfile } from "@shared/types";

export function isProductHead(role: Role | string): boolean {
  return normalizeRole(role) === "product_head";
}

export function canWriteFinancials(role: Role): boolean {
  return role === "admin" || role === "hr_finance";
}

/** Admin and HR write every product. Product Heads write only assigned products. */
export function canWriteAssignedFinancials(profile: UserProfile): boolean {
  return canWriteFinancials(profile.role) || (isProductHead(profile.role) && profile.productIds.length > 0);
}

export function canManageProducts(role: Role): boolean {
  return role === "admin";
}

/** Products stay with Admin and HR / Finance. */
export function canAccessOperationsModules(role: Role): boolean {
  return role === "admin" || role === "hr_finance";
}

/** Infrastructure Costs is visible to every signed-in role. Admin and HR write company bills. Product Heads write assigned products. */
export function canAccessInfrastructureCosts(role: Role | string): boolean {
  const normalized = normalizeRole(role);
  return normalized === "admin" || normalized === "hr_finance" || normalized === "product_head" || normalized === "viewer";
}

/** Admin and HR write every infrastructure bill. Product Heads write only assigned products. */
export function canWriteInfrastructure(profile: UserProfile): boolean {
  return canWriteAssignedFinancials(profile);
}

/** Company-wide infrastructure bills stay with Admin and HR / Finance. */
export function canViewCompanyInfrastructure(role: Role | string): boolean {
  return canWriteFinancials(normalizeRole(role));
}

export function canViewInfrastructureProduct(profile: UserProfile, productId: string): boolean {
  if (!productId || productId === "all") return false;
  if (canViewCompanyInfrastructure(profile.role) || hasCompanyAccess(profile)) return true;
  return profile.productIds.includes(productId);
}

/** Product ids whose allocated infrastructure lines this user may query. */
export function infrastructureLineProductIds(profile: UserProfile, productId: string, visibleProductIds: string[] = []): string[] {
  if (canViewCompanyInfrastructure(profile.role)) {
    return productId === "all" ? [] : [productId];
  }
  if (hasCompanyAccess(profile)) {
    if (productId === "all") return visibleProductIds;
    return [productId];
  }
  if (productId === "all") return profile.productIds;
  return profile.productIds.includes(productId) ? [productId] : [];
}

/** Employee Costs is available to every signed-in role. Product teams see assigned shares only. */
export function canAccessEmployeeCosts(role: Role | string): boolean {
  const normalized = normalizeRole(role);
  return normalized === "admin" || normalized === "hr_finance" || normalized === "product_head" || normalized === "viewer";
}

export function canViewSalaries(role: Role): boolean {
  return role === "admin" || role === "hr_finance";
}

/** Common team headcount stays with Admin and HR / Finance. */
export function canViewCommonHeadcount(role: Role | string): boolean {
  return canViewSalaries(normalizeRole(role));
}

export function canManageAssignedEmployees(profile: UserProfile): boolean {
  return canViewSalaries(profile.role);
}

export function assignedProductIds(profile: UserProfile): string[] {
  return canWriteFinancials(profile.role) || hasCompanyAccess(profile) ? [] : profile.productIds;
}

export function ownsAssignedProducts(profile: UserProfile, productIds: string[]): boolean {
  if (canWriteFinancials(profile.role)) return true;
  if (!isProductHead(profile.role) || productIds.length === 0) return false;
  return productIds.every((productId) => profile.productIds.includes(productId));
}

/** Full payroll register: every employee and their total monthly cost. Product filters use shares instead. */
export function salaryRegisterVisible(profile: UserProfile, productId: string): boolean {
  return canViewSalaries(profile.role) && productId === "all";
}

/**
 * Product ids whose employee cost shares this user may query.
 * Admin and HR pass a single product when a product is selected.
 * Everyone else is limited to their assigned products.
 */
export function employeeShareProductIds(profile: UserProfile, productId: string): string[] {
  if (canViewSalaries(profile.role)) return productId === "all" ? [] : [productId];
  if (!isProductHead(profile.role)) return [];
  if (productId === "all") return profile.productIds;
  return profile.productIds.includes(productId) ? [productId] : [];
}

/** Named employee shares stay with Admin, HR / Finance, and assigned Product Heads. Viewers see product totals only. */
export function canViewProductEmployeeShares(profile: UserProfile, productId: string): boolean {
  if (!productId || productId === "all") return false;
  if (canViewSalaries(profile.role)) return true;
  return isProductHead(profile.role) && profile.productIds.includes(productId);
}

/** Allocation percentages stay with Admin and HR / Finance. Product shares show amounts only. */
export function canViewAllocationPercent(role: Role | string): boolean {
  return canViewSalaries(normalizeRole(role));
}

/** Company payroll totals stay with Admin and HR. Product views use allocated shares only. */
export function employeeCostSummaryScope(profile: UserProfile, productId: string): "company" | "product" | "hidden" {
  if (canViewSalaries(profile.role) && productId === "all") return "company";
  if (employeeShareProductIds(profile, productId).length > 0) return "product";
  if (productId && productId !== "all" && profile.productIds.includes(productId)) return "product";
  return "hidden";
}

export function canManageAccess(role: Role): boolean {
  return role === "admin";
}

/** Only Admin can rearrange the company-wide sidebar. Other roles read the saved order. */
export function canCustomizeSidebar(role: Role): boolean {
  return canManageAccess(role);
}

/** Category create, disable, and delete stay with Admin, matching Settings access. */
export function canManageCategories(role: Role): boolean {
  return canManageAccess(role);
}

export function hasCompanyAccess(profile: UserProfile): boolean {
  return profile.role === "admin" || profile.role === "hr_finance";
}

export function accessScopeKey(profile: UserProfile | null): string {
  if (!profile) return "none";
  return `${profile.id}|${profile.role}|${[...profile.productIds].sort().join(",")}`;
}
