import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Menu, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { DEFAULT_SIDEBAR_ORDER, sanitizeSidebarOrder, type SidebarModuleId } from "@shared/sidebar-order";
import { CURRENCIES } from "@shared/types";
import { periodLabel, reportingPeriods } from "@shared/periods";
import { SidebarNav } from "@/components/layout/SidebarNav";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { ROLE_LABEL } from "@/lib/labels";
import { overviewProductSelectValue, resolveOverviewProductId } from "@/lib/overview-scope";
import { accessScopeKey, canCustomizeSidebar, hasCompanyAccess } from "@/lib/permissions";
import { sortProductsByCode } from "@/lib/product-sort";
import { errorMessage } from "@/lib/utils";
import { ensureOpenReportingMonth, getSidebarOrder, listProducts, resetSidebarOrder, saveSidebarOrder, subscribeSidebarOrder } from "@/services/api";

const META: Record<string, { title: string; description: string }> = {
  "/": { title: "Finance Dashboard", description: "Consolidated revenue, cost, and contribution across products" },
  "/workspace": { title: "Product Workspace", description: "Revenue, allocated cost, and contribution for one product" },
  "/products": { title: "Products", description: "Add and maintain the products included in BayIQ" },
  "/revenue": { title: "Revenue", description: "Record product revenue, refunds, and adjustments" },
  "/expenses": { title: "Expenses", description: "Track direct, shared, and company-level costs" },
  "/ai-costs": { title: "AI Costs", description: "Subscriptions, API usage, models, and allocated AI spend" },
  "/marketing-costs": { title: "Marketing Costs", description: "Campaign, agency, and allocated marketing spend" },
  "/employees": { title: "Employee Costs", description: "Payroll cost and product allocation" },
  "/infrastructure": { title: "Infrastructure Costs", description: "AWS, Firebase, hosting, and shared platform cost" },
  "/reports": { title: "Reports", description: "Filter, review, and export financial reports" },
  "/settings": { title: "Settings", description: "Company defaults, categories, and user management" },
};

export function AppShell() {
  const { profile, signOutUser } = useAuth();
  const client = useQueryClient();
  const { currency, period, productId, setCurrency, setPeriod, setProductId, headerAction } = useFilters();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const products = useQuery({ queryKey: ["products", accessScopeKey(profile)], queryFn: listProducts, enabled: !!profile });
  const sidebarOrder = useQuery({ queryKey: ["sidebar-order"], queryFn: getSidebarOrder, enabled: !!profile });
  const [customizing, setCustomizing] = useState(false);
  const [draftOrder, setDraftOrder] = useState<SidebarModuleId[]>(DEFAULT_SIDEBAR_ORDER);
  const [savingOrder, setSavingOrder] = useState(false);
  const meta = META[location.pathname] ?? META["/"];
  const company = profile ? hasCompanyAccess(profile) : false;
  const visible = useMemo(() => {
    const list = sortProductsByCode((products.data ?? []).filter((product) => !product.archived));
    if (!profile || company) return list;
    return list.filter((product) => profile.productIds.includes(product.id));
  }, [products.data, profile, company]);

  useEffect(() => {
    if (!profile || products.isLoading) return;
    const next = resolveOverviewProductId(profile, productId, visible.map((product) => product.id));
    if (next !== productId) setProductId(next);
  }, [profile, products.isLoading, visible, productId, setProductId]);

  const periods = reportingPeriods();
  useEffect(() => {
    if (!periods.includes(period)) setPeriod(periods[0]);
  }, [period, periods, setPeriod]);
  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    void ensureOpenReportingMonth(profile.id).then((created) => {
      if (!cancelled && created > 0) void client.invalidateQueries();
    });
    return () => {
      cancelled = true;
    };
  }, [profile, client]);

  useEffect(() => {
    if (!profile) return;
    return subscribeSidebarOrder(() => {
      void client.invalidateQueries({ queryKey: ["sidebar-order"] });
    });
  }, [profile, client]);

  const savedOrder = sanitizeSidebarOrder(sidebarOrder.data ?? DEFAULT_SIDEBAR_ORDER);

  async function saveOrder() {
    if (!profile || !canCustomizeSidebar(profile.role)) return;
    setSavingOrder(true);
    try {
      await saveSidebarOrder(draftOrder);
      await client.invalidateQueries({ queryKey: ["sidebar-order"] });
      setCustomizing(false);
      toast.success("Sidebar order saved for everyone");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSavingOrder(false);
    }
  }

  async function resetOrder() {
    if (!profile || !canCustomizeSidebar(profile.role)) return;
    setSavingOrder(true);
    try {
      await resetSidebarOrder();
      await client.invalidateQueries({ queryKey: ["sidebar-order"] });
      setDraftOrder([...DEFAULT_SIDEBAR_ORDER]);
      setCustomizing(false);
      toast.success("Sidebar order reset to the company default");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSavingOrder(false);
    }
  }

  const sidebar = (
    <SidebarNav
      profile={profile}
      order={savedOrder}
      customizing={customizing}
      draftOrder={draftOrder}
      saving={savingOrder}
      onStartCustomize={() => {
        setDraftOrder(savedOrder);
        setCustomizing(true);
      }}
      onDraftOrder={setDraftOrder}
      onSave={() => void saveOrder()}
      onCancel={() => {
        setDraftOrder(savedOrder);
        setCustomizing(false);
        toast.message("Sidebar changes cancelled");
      }}
      onReset={() => void resetOrder()}
      onNavigate={() => setOpen(false)}
    />
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="hidden lg:block">{sidebar}</aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[#0B1020]/50" onClick={() => setOpen(false)} aria-label="Close menu" />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">{sidebar}</div>
        </div>
      ) : null}
      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-[#E6E8EF] bg-white/95 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 lg:px-6">
            <button type="button" className="grid size-10 place-items-center rounded-lg border border-[#E6E8EF] lg:hidden" onClick={() => setOpen((value) => !value)} aria-label="Open menu">
              {open ? <X className="size-4" /> : <Menu className="size-4" />}
            </button>
            <div className="min-w-48 flex-1">
              <h1 className="text-lg font-semibold leading-7 tracking-tight text-[#12141A]">{meta.title}</h1>
              <p className="text-sm leading-5 text-[#667085]">{meta.description}</p>
            </div>
            <select className="dash-control" value={period} onChange={(event) => setPeriod(event.target.value)} aria-label="Reporting period">
              {periods.map((value) => (
                <option key={value} value={value}>
                  {periodLabel(value)}
                </option>
              ))}
            </select>
            <select className="dash-control" value={currency} onChange={(event) => setCurrency(event.target.value)} aria-label="Currency">
              {CURRENCIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <select className="dash-control max-w-48" value={profile ? overviewProductSelectValue(profile, productId, visible.map((product) => product.id)) : productId} onChange={(event) => setProductId(event.target.value)} aria-label="Product">
              {company ? <option value="all">All products</option> : null}
              {visible.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
            {headerAction ? (
              <button type="button" onClick={headerAction.onClick} className="h-10 rounded-lg bg-[#6D28D9] px-3 text-sm font-medium text-white hover:bg-[#5B21B6]">
                {headerAction.label}
              </button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger className="flex h-10 items-center gap-2 rounded-lg border border-[#E6E8EF] bg-white px-2 pr-3">
                <span className="grid size-7 place-items-center rounded-full bg-[#F5F3FF] text-xs font-semibold text-[#6D28D9]">
                  {(profile?.displayName ?? "U").slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden text-left sm:block">
                  <span className="block text-sm leading-4 font-medium">{profile?.displayName}</span>
                  <span className="block text-[11px] text-[#667085]">{profile ? ROLE_LABEL[profile.role] : ""}</span>
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <div className="px-3 py-2 text-xs text-[#667085]">{profile?.email}</div>
                <DropdownMenuItem onSelect={() => void signOutUser()}>
                  <span className="inline-flex items-center gap-2">
                    <LogOut className="size-4" /> Sign out
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="px-4 py-5 lg:px-6 lg:py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
