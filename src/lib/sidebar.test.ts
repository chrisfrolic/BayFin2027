import { describe, expect, it } from "vitest";
import { SIDEBAR_MODULE_IDS } from "@shared/sidebar-order";
import type { UserProfile } from "@shared/types";
import { canSeeSidebarModule, visibleSidebarModuleIds } from "./sidebar";

function profile(role: UserProfile["role"]): UserProfile {
  return {
    id: role,
    email: `${role}@example.com`,
    displayName: role,
    role,
    productIds: role === "admin" || role === "hr_finance" ? [] : ["inboxeagle"],
    companyAccess: role === "admin" || role === "hr_finance",
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
}

const customOrder = [
  "overview",
  "revenue",
  "products",
  "expenses",
  "ai-costs",
  "marketing-costs",
  "employees",
  "infrastructure",
  "workspace",
  "reports",
  "settings",
];

describe("sidebar module visibility", () => {
  it("keeps existing role access while following the global order", () => {
    expect(visibleSidebarModuleIds(profile("admin"), customOrder, [...SIDEBAR_MODULE_IDS])).toEqual(customOrder);
    expect(visibleSidebarModuleIds(profile("hr_finance"), customOrder, [...SIDEBAR_MODULE_IDS])).toEqual(customOrder.filter((id) => id !== "settings"));
    expect(visibleSidebarModuleIds(profile("product_head"), customOrder, [...SIDEBAR_MODULE_IDS])).toEqual([
      "overview",
      "revenue",
      "expenses",
      "ai-costs",
      "marketing-costs",
      "employees",
      "infrastructure",
      "workspace",
      "reports",
    ]);
    expect(visibleSidebarModuleIds(profile("viewer"), customOrder, [...SIDEBAR_MODULE_IDS])).toEqual([
      "overview",
      "revenue",
      "expenses",
      "ai-costs",
      "marketing-costs",
      "employees",
      "infrastructure",
      "workspace",
      "reports",
    ]);
  });

  it("does not grant extra modules through ordering", () => {
    expect(canSeeSidebarModule(profile("viewer"), "products")).toBe(false);
    expect(canSeeSidebarModule(profile("viewer"), "settings")).toBe(false);
    expect(canSeeSidebarModule(profile("product_head"), "products")).toBe(false);
    expect(canSeeSidebarModule(profile("hr_finance"), "settings")).toBe(false);
    expect(canSeeSidebarModule(profile("admin"), "settings")).toBe(true);
  });
});
