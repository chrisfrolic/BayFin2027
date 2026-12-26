import type { FinancialSummary, UserProfile } from "@shared/types";
import { combineAssigned } from "@/lib/combine";
import { accessScopeKey, hasCompanyAccess } from "@/lib/permissions";

export function overviewSummaryQueryKey(
  currency: string,
  period: string,
  productId: string,
  profile: UserProfile,
  suffix: string,
): [string, string, string, string, string, string] {
  return ["summary", currency, period, productId, accessScopeKey(profile), suffix];
}

export function resolveOverviewProductId(profile: UserProfile, productId: string, visibleIds: string[]): string {
  if (visibleIds.length === 0) return productId;
  if (hasCompanyAccess(profile)) {
    if (productId === "all" || visibleIds.includes(productId)) return productId;
    return "all";
  }
  if (visibleIds.includes(productId)) return productId;
  return visibleIds[0] ?? productId;
}

export function overviewProductSelectValue(profile: UserProfile, productId: string, visibleIds: string[]): string {
  return resolveOverviewProductId(profile, productId, visibleIds);
}

export async function loadOverviewSummary(
  currency: string,
  period: string,
  profile: UserProfile,
  productId: string,
  getSummary: (currency: string, period: string, productId: string | null) => Promise<FinancialSummary | null>,
): Promise<FinancialSummary | null> {
  const company = hasCompanyAccess(profile);
  if (company && productId === "all") return getSummary(currency, period, null);
  if (productId !== "all") {
    if (!company && !profile.productIds.includes(productId)) return null;
    return getSummary(currency, period, productId);
  }
  const assigned = profile.productIds;
  if (assigned.length === 0) return null;
  const parts = (await Promise.all(assigned.map((id) => getSummary(currency, period, id)))).filter((item): item is FinancialSummary => item != null);
  return parts.length ? combineAssigned(parts, currency, period) : null;
}
