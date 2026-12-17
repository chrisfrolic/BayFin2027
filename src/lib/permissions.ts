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

export function canManageAccess(role: Role): boolean {
  return role === "admin";
}

export function hasCompanyAccess(profile: UserProfile): boolean {
  return profile.role === "admin" || profile.role === "hr_finance" || profile.companyAccess;
}
