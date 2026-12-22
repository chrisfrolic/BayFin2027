import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Server,
  Settings,
  Shield,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { CURRENCIES } from "@shared/types";
import { periodLabel, reportingPeriods } from "@shared/periods";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { ROLE_LABEL } from "@/lib/labels";
import { canAccessEmployeeCosts, canAccessInfrastructureCosts, canAccessOperationsModules, hasCompanyAccess } from "@/lib/permissions";
import { ensureOpenReportingMonth, listProducts } from "@/services/api";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/workspace", label: "Product Workspace", icon: Layers },
  { to: "/products", label: "Products", icon: Package, operations: true },
  { to: "/revenue", label: "Revenue", icon: Wallet },
  { to: "/expenses", label: "Expenses", icon: Receipt },
  { to: "/employees", label: "Employee Costs", icon: Users, employeeCosts: true },
  { to: "/infrastructure", label: "Infrastructure Costs", icon: Server, infrastructure: true },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/settings", label: "Settings", icon: Settings, admin: true },
];

const META: Record<string, { title: string; description: string }> = {
  "/": { title: "Finance Dashboard", description: "Consolidated revenue, cost, and contribution across products" },
  "/workspace": { title: "Product Workspace", description: "Revenue, allocated cost, and contribution for one product" },
  "/products": { title: "Products", description: "Add and maintain the products included in BayIQ" },
  "/revenue": { title: "Revenue", description: "Record product revenue, refunds, and adjustments" },
  "/expenses": { title: "Expenses", description: "Track direct, shared, and company-level costs" },
  "/employees": { title: "Employee Costs", description: "Payroll cost and product allocation" },
  "/infrastructure": { title: "Infrastructure Costs", description: "AWS, Firebase, hosting, and shared platform cost" },
  "/reports": { title: "Reports", description: "Filter, review, and export financial reports" },
  "/settings": { title: "Settings", description: "Company defaults, categories, and access" },
  "/security": { title: "Security", description: "Email verification and authenticator enrollment" },
};

export function AppShell() {
  const { profile, signOutUser } = useAuth();
  const client = useQueryClient();
  const { currency, period, productId, setCurrency, setPeriod, setProductId, headerAction } = useFilters();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts, enabled: !!profile });
  const meta = META[location.pathname] ?? META["/"];
  const company = profile ? hasCompanyAccess(profile) : false;
  const visible = useMemo(() => {
    const list = (products.data ?? []).filter((product) => !product.archived);
    if (!profile || company) return list;
    return list.filter((product) => profile.productIds.includes(product.id));
  }, [products.data, profile, company]);

  useEffect(() => {
    if (!profile || company) return;
    if (!visible.some((product) => product.id === productId)) setProductId(visible[0]?.id ?? "all");
  }, [profile, company, visible, productId, setProductId]);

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

  const sidebar = (
    <div className="flex h-full flex-col bg-[#0B1220] text-white">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="grid size-9 place-items-center rounded-xl bg-[#6D28D9] text-sm font-semibold">B</div>
        <div>
          <div className="text-sm font-semibold tracking-[0.16em]">BAYIQ</div>
          <div className="text-[11px] text-[#98A2B3]">Finance</div>
        </div>
      </div>
      <nav className="flex-1 space-y-1 px-3">
        {NAV.filter((item) => {
          if (!profile) return false;
          if (item.admin && profile.role !== "admin") return false;
          if (item.operations && !canAccessOperationsModules(profile.role)) return false;
          if ("employeeCosts" in item && item.employeeCosts && !canAccessEmployeeCosts(profile.role)) return false;
          if ("infrastructure" in item && item.infrastructure && !canAccessInfrastructureCosts(profile.role)) return false;
          return true;
        }).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-[#D0D5DD] hover:bg-white/10 hover:text-white",
                isActive && "bg-[#6D28D9] text-white",
              )
            }
          >
            <item.icon className="size-4" />
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 px-5 py-4 text-xs leading-5 text-[#98A2B3]">One dashboard. All products. Complete financial visibility.</div>
    </div>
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
            <select className="dash-control max-w-48" value={visible.some((product) => product.id === productId) || (company && productId === "all") ? productId : "all"} onChange={(event) => setProductId(event.target.value)} aria-label="Product">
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
                <DropdownMenuItem onSelect={() => navigate("/security")}>
                  <span className="inline-flex items-center gap-2">
                    <Shield className="size-4" /> Security
                  </span>
                </DropdownMenuItem>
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
