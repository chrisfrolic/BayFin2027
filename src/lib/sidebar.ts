import { orderSidebarModules, type SidebarModuleId } from "@shared/sidebar-order";
import type { UserProfile } from "@shared/types";
import { canAccessEmployeeCosts, canAccessInfrastructureCosts, canAccessOperationsModules } from "@/lib/permissions";

export function canSeeSidebarModule(profile: UserProfile, id: SidebarModuleId): boolean {
  if (id === "products") return canAccessOperationsModules(profile.role);
  if (id === "employees") return canAccessEmployeeCosts(profile.role);
  if (id === "infrastructure") return canAccessInfrastructureCosts(profile.role);
  if (id === "settings") return profile.role === "admin";
  return true;
}

export function visibleSidebarModuleIds(profile: UserProfile | null, order: unknown, moduleIds: SidebarModuleId[]): SidebarModuleId[] {
  if (!profile) return [];
  return orderSidebarModules(
    moduleIds.filter((id) => canSeeSidebarModule(profile, id)).map((id) => ({ id })),
    order,
  ).map((item) => item.id);
}
