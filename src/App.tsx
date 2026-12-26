import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LoadingBlock } from "@/components/states";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { FilterProvider } from "@/context/FilterContext";
import { firebaseConfigured } from "@/lib/firebase";
import { accessScopeKey, canAccessEmployeeCosts, canAccessInfrastructureCosts, canAccessOperationsModules, canManageAccess } from "@/lib/permissions";
import LoginPage from "@/pages/LoginPage";

const OverviewPage = lazy(() => import("@/pages/OverviewPage"));
const WorkspacePage = lazy(() => import("@/pages/WorkspacePage"));
const ProductsPage = lazy(() => import("@/pages/ProductsPage"));
const RevenuePage = lazy(() => import("@/pages/RevenuePage"));
const ExpensesPage = lazy(() => import("@/pages/ExpensesPage"));
const AiCostsPage = lazy(() => import("@/pages/AiCostsPage"));
const MarketingCostsPage = lazy(() => import("@/pages/MarketingCostsPage"));
const EmployeesPage = lazy(() => import("@/pages/EmployeesPage"));
const InfrastructurePage = lazy(() => import("@/pages/InfrastructurePage"));
const ReportsPage = lazy(() => import("@/pages/ReportsPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 } },
});

function AccessQuerySync() {
  const { profile } = useAuth();
  const client = useQueryClient();
  const scope = accessScopeKey(profile);
  const previous = useRef(scope);
  useEffect(() => {
    if (previous.current === scope) return;
    previous.current = scope;
    void client.invalidateQueries();
  }, [client, scope]);
  return null;
}

function RequireAuth() {
  const { user, profile, loading } = useAuth();
  if (loading) return <div className="grid min-h-screen place-items-center"><LoadingBlock label="Signing in…" /></div>;
  if (!user || !profile) return <Navigate to="/login" replace />;
  if (!user.emailVerified) return <Navigate to="/login" replace />;
  return <AppShell />;
}

function RequireAdminModule({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  if (!profile || !canManageAccess(profile.role)) return <Navigate to="/" replace />;
  return children;
}

function RequireOperationsModule({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  if (!profile || !canAccessOperationsModules(profile.role)) return <Navigate to="/" replace />;
  return children;
}

function RequireEmployeeCosts({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  if (!profile || !canAccessEmployeeCosts(profile.role)) return <Navigate to="/" replace />;
  return children;
}

function RequireInfrastructureCosts({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  if (!profile || !canAccessInfrastructureCosts(profile.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  if (!firebaseConfigured) {
    return <div className="grid min-h-screen place-items-center p-6 text-center"><div><h1 className="text-xl font-semibold">BayIQ needs Firebase configuration</h1><p className="mt-2 text-sm text-[#667085]">Copy .env.example to .env.local and set the project keys.</p></div></div>;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AccessQuerySync />
        <FilterProvider>
          <TooltipProvider delayDuration={120} skipDelayDuration={200}>
            <BrowserRouter>
              <AppErrorBoundary>
                <Suspense fallback={<div className="p-6"><LoadingBlock /></div>}>
                  <Routes>
                    <Route path="/login" element={<LoginPage />} />
                    <Route element={<RequireAuth />}>
                      <Route index element={<OverviewPage />} />
                      <Route path="workspace" element={<WorkspacePage />} />
                      <Route path="products" element={<RequireOperationsModule><ProductsPage /></RequireOperationsModule>} />
                      <Route path="revenue" element={<RevenuePage />} />
                      <Route path="expenses" element={<ExpensesPage />} />
                      <Route path="ai-costs" element={<AiCostsPage />} />
                      <Route path="marketing-costs" element={<MarketingCostsPage />} />
                      <Route path="employees" element={<RequireEmployeeCosts><EmployeesPage /></RequireEmployeeCosts>} />
                      <Route path="infrastructure" element={<RequireInfrastructureCosts><InfrastructurePage /></RequireInfrastructureCosts>} />
                      <Route path="reports" element={<ReportsPage />} />
                      <Route path="settings" element={<RequireAdminModule><SettingsPage /></RequireAdminModule>} />
                    </Route>
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </AppErrorBoundary>
            </BrowserRouter>
          </TooltipProvider>
          <Toaster richColors position="top-right" />
        </FilterProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { message: string }> {
  state = { message: "" };

  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }

  render() {
    if (this.state.message) {
      return <div className="grid min-h-screen place-items-center p-6"><div className="max-w-md text-center"><h1 className="text-xl font-semibold">BayIQ hit an unexpected error</h1><p className="mt-2 text-sm text-[#667085]">{this.state.message}</p></div></div>;
    }
    return this.props.children;
  }
}
