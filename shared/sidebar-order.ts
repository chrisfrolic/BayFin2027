export const SIDEBAR_MODULE_IDS = [
  "overview",
  "workspace",
  "products",
  "revenue",
  "expenses",
  "ai-costs",
  "marketing-costs",
  "employees",
  "infrastructure",
  "reports",
  "settings",
] as const;

export type SidebarModuleId = (typeof SIDEBAR_MODULE_IDS)[number];

export const DEFAULT_SIDEBAR_ORDER: SidebarModuleId[] = [...SIDEBAR_MODULE_IDS];

export function isSidebarModuleId(value: unknown): value is SidebarModuleId {
  return typeof value === "string" && (SIDEBAR_MODULE_IDS as readonly string[]).includes(value);
}

export function isCompleteSidebarOrder(value: unknown): value is SidebarModuleId[] {
  if (!Array.isArray(value) || value.length !== SIDEBAR_MODULE_IDS.length) return false;
  const seen = new Set<SidebarModuleId>();
  for (const item of value) {
    if (!isSidebarModuleId(item) || seen.has(item)) return false;
    seen.add(item);
  }
  return seen.size === SIDEBAR_MODULE_IDS.length;
}

/** Keep approved IDs in the saved sequence, then append any missing modules in the default order. */
export function sanitizeSidebarOrder(value: unknown): SidebarModuleId[] {
  const seen = new Set<SidebarModuleId>();
  const next: SidebarModuleId[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!isSidebarModuleId(item) || seen.has(item)) continue;
      seen.add(item);
      next.push(item);
    }
  }
  for (const id of DEFAULT_SIDEBAR_ORDER) {
    if (seen.has(id)) continue;
    const later = DEFAULT_SIDEBAR_ORDER.slice(DEFAULT_SIDEBAR_ORDER.indexOf(id) + 1).find((candidate) => next.includes(candidate));
    if (later) next.splice(next.indexOf(later), 0, id);
    else next.push(id);
    seen.add(id);
  }
  return next;
}

export function orderSidebarModules<T extends { id: SidebarModuleId }>(items: T[], order: unknown): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return sanitizeSidebarOrder(order)
    .map((id) => byId.get(id))
    .filter((item): item is T => item != null);
}

export function moveSidebarModule(order: SidebarModuleId[], fromId: SidebarModuleId, toId: SidebarModuleId): SidebarModuleId[] {
  const next = sanitizeSidebarOrder(order);
  const from = next.indexOf(fromId);
  const to = next.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
