import type { Role, UserProfile } from "@shared/types";

export function canWriteFinancials(role: Role): boolean {
  return role === "admin" || role === "hr_finance";
}

export function canManageProducts(role: Role): boolean {
  return role === "admin";
}

export function canViewSalaries(role: Role): boolean {
  return role === "admin" || role === "hr_finance";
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
  if (productId === "all") return profile.productIds;
  return profile.productIds.includes(productId) ? [productId] : [];
}

export function canManageAccess(role: Role): boolean {
  return role === "admin";
}

export function hasCompanyAccess(profile: UserProfile): boolean {
  return profile.role === "admin" || profile.role === "hr_finance" || profile.companyAccess;
}
