import {
  BarChart3,
  GripVertical,
  Layers,
  LayoutDashboard,
  Megaphone,
  Sparkles,
  Package,
  Receipt,
  Server,
  Settings,
  SlidersHorizontal,
  Users,
  Wallet,
} from "lucide-react";
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { moveSidebarModule, orderSidebarModules, type SidebarModuleId } from "@shared/sidebar-order";
import type { UserProfile } from "@shared/types";
import { canCustomizeSidebar } from "@/lib/permissions";
import { canSeeSidebarModule } from "@/lib/sidebar";
import { cn } from "@/lib/utils";

export const SIDEBAR_MODULES: { id: SidebarModuleId; to: string; label: string; icon: typeof LayoutDashboard; end?: boolean }[] = [
  { id: "overview", to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { id: "workspace", to: "/workspace", label: "Product Workspace", icon: Layers },
  { id: "products", to: "/products", label: "Products", icon: Package },
  { id: "revenue", to: "/revenue", label: "Revenue", icon: Wallet },
  { id: "expenses", to: "/expenses", label: "Expenses", icon: Receipt },
  { id: "ai-costs", to: "/ai-costs", label: "AI Costs", icon: Sparkles },
  { id: "marketing-costs", to: "/marketing-costs", label: "Marketing Costs", icon: Megaphone },
  { id: "employees", to: "/employees", label: "Employee Costs", icon: Users },
  { id: "infrastructure", to: "/infrastructure", label: "Infrastructure Costs", icon: Server },
  { id: "reports", to: "/reports", label: "Reports", icon: BarChart3 },
  { id: "settings", to: "/settings", label: "Settings", icon: Settings },
];

export function visibleSidebarModules(profile: UserProfile | null, order: unknown) {
  if (!profile) return [];
  return orderSidebarModules(
    SIDEBAR_MODULES.filter((item) => canSeeSidebarModule(profile, item.id)),
    order,
  );
}

interface SidebarNavProps {
  profile: UserProfile | null;
  order: SidebarModuleId[];
  customizing: boolean;
  draftOrder: SidebarModuleId[];
  saving: boolean;
  onStartCustomize: () => void;
  onDraftOrder: (order: SidebarModuleId[]) => void;
  onSave: () => void;
  onCancel: () => void;
  onReset: () => void;
  onNavigate: () => void;
}

export function SidebarNav({
  profile,
  order,
  customizing,
  draftOrder,
  saving,
  onStartCustomize,
  onDraftOrder,
  onSave,
  onCancel,
  onReset,
  onNavigate,
}: SidebarNavProps) {
  const [draggingId, setDraggingId] = useState<SidebarModuleId | null>(null);
  const location = useLocation();
  const admin = profile ? canCustomizeSidebar(profile.role) : false;
  const items = useMemo(() => {
    if (customizing && admin) return orderSidebarModules(SIDEBAR_MODULES, draftOrder);
    return visibleSidebarModules(profile, order);
  }, [admin, customizing, draftOrder, order, profile]);

  function reorderTo(targetId: SidebarModuleId) {
    if (!draggingId || draggingId === targetId) return;
    onDraftOrder(moveSidebarModule(draftOrder, draggingId, targetId));
  }

  function onHandlePointerDown(id: SidebarModuleId, event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggingId(id);
  }

  function onHandlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!draggingId) return;
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-module-id]");
    const targetId = row?.getAttribute("data-module-id");
    if (targetId && SIDEBAR_MODULES.some((item) => item.id === targetId)) reorderTo(targetId as SidebarModuleId);
  }

  function onHandlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDraggingId(null);
  }

  return (
    <div className="flex h-full flex-col bg-[#0B1220] text-white">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="grid size-9 place-items-center rounded-xl bg-[#6D28D9] text-sm font-semibold">B</div>
        <div>
          <div className="text-sm font-semibold tracking-[0.16em]">BAYIQ</div>
          <div className="text-[11px] text-[#98A2B3]">Finance</div>
        </div>
      </div>
      {customizing && admin ? (
        <div className="px-5 pb-3 text-[11px] leading-4 text-[#98A2B3]">Drag modules into the company-wide order. Hidden modules stay hidden for other roles.</div>
      ) : null}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3">
        {items.map((item) => {
          const rowClass = (isActive: boolean) =>
            cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-[#D0D5DD] hover:bg-white/10 hover:text-white",
              isActive && "bg-[#6D28D9] text-white",
              draggingId === item.id && "opacity-70 ring-1 ring-white/30",
            );
          if (customizing && admin) {
            const isActive = item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
            return (
              <div
                key={item.id}
                data-module-id={item.id}
                className={rowClass(isActive)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  reorderTo(item.id);
                  setDraggingId(null);
                }}
              >
                <button
                  type="button"
                  draggable
                  aria-label={`Drag ${item.label}`}
                  className="grid size-6 shrink-0 cursor-grab place-items-center rounded text-[#98A2B3] hover:text-white active:cursor-grabbing"
                  onPointerDown={(event) => onHandlePointerDown(item.id, event)}
                  onPointerMove={onHandlePointerMove}
                  onPointerUp={onHandlePointerUp}
                  onPointerCancel={onHandlePointerUp}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", item.id);
                    setDraggingId(item.id);
                  }}
                  onDragEnd={() => setDraggingId(null)}
                >
                  <GripVertical className="size-4" />
                </button>
                <item.icon className="size-4" />
                {item.label}
              </div>
            );
          }
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) => rowClass(isActive)}
            >
              <item.icon className="size-4" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>
      {admin ? (
        <div className="space-y-2 border-t border-white/10 px-3 py-3">
          {customizing ? (
            <>
              <button type="button" disabled={saving} onClick={onSave} className="h-9 w-full rounded-lg bg-[#6D28D9] text-sm font-medium text-white hover:bg-[#5B21B6] disabled:opacity-50">
                {saving ? "Saving…" : "Save Order"}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={saving} onClick={onCancel} className="h-9 rounded-lg border border-white/15 text-sm text-[#D0D5DD] hover:bg-white/10 hover:text-white disabled:opacity-50">
                  Cancel
                </button>
                <button type="button" disabled={saving} onClick={onReset} className="h-9 rounded-lg border border-white/15 text-sm text-[#D0D5DD] hover:bg-white/10 hover:text-white disabled:opacity-50">
                  Reset to Default
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={onStartCustomize} className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-white/15 text-sm text-[#D0D5DD] hover:bg-white/10 hover:text-white">
              <SlidersHorizontal className="size-4" />
              Customize Menu
            </button>
          )}
        </div>
      ) : null}
      <div className="border-t border-white/10 px-5 py-4 text-xs leading-5 text-[#98A2B3]">One dashboard. All products. Complete financial visibility.</div>
    </div>
  );
}
