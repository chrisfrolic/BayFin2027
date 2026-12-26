import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DollarSign, Percent, Receipt, Scale, Users, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatBps, formatMoney, percentChangeBps } from "@shared/money";
import { periodLabel, previousPeriod } from "@shared/periods";
import { DonutChart } from "@/components/charts";
import { AlertList, DashboardPanel, DashboardTable, InsightStat } from "@/components/dashboard";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { useFilters, useHeaderAction } from "@/context/FilterContext";
import { exportCsv, majorUnits } from "@/lib/export";
import { overviewKpiScope, overviewKpiTooltips } from "@/lib/kpi-tooltips";
import { loadOverviewSummary, overviewSummaryQueryKey, resolveOverviewProductId } from "@/lib/overview-scope";
import { categoryLabel, infraGroup } from "@/lib/labels";
import { canAccessOperationsModules, canViewCompanyInfrastructure, canViewSalaries, canWriteFinancials, employeeCostSummaryScope, employeeShareProductIds, hasCompanyAccess, infrastructureLineProductIds } from "@/lib/permissions";
import { errorMessage } from "@/lib/utils";
import {
  getSettings,
  getSummary,
  listCommonEmployeeCosts,
  listAllocations,
  listEmployeeCostLines,
  listEmployees,
  listCategories,
  listExpenseLines,
  listExpenses,
  listInfrastructure,
  listInfrastructureLines,
  listProducts,
  recomputePeriod,
} from "@/services/api";
import { listAiCostLines, listAiCosts } from "@/services/ai-costs";
import { listMarketingCostLines, listMarketingCosts } from "@/services/marketing";

export default function OverviewPage() {
  const { profile } = useAuth();
  const { currency, period, productId, setProductId } = useFilters();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "revenue", dir: "desc" });
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const company = profile ? hasCompanyAccess(profile) : false;
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const visibleIds = (products.data ?? []).filter((product) => !product.archived && (company || profile?.productIds.includes(product.id))).map((product) => product.id);
  const scopedProductId = profile ? resolveOverviewProductId(profile, productId, visibleIds) : productId;
  const summaryScope = profile ? employeeCostSummaryScope(profile, scopedProductId) : "hidden";
  const shareIds = profile ? employeeShareProductIds(profile, scopedProductId) : [];
  const summary = useQuery({
    queryKey: profile ? overviewSummaryQueryKey(currency, period, scopedProductId, profile, "scope") : ["summary", currency, period, scopedProductId, "scope"],
    enabled: !!profile && !products.isLoading,
    queryFn: () => loadOverviewSummary(currency, period, profile!, scopedProductId, getSummary),
  });
  const previous = useQuery({
    queryKey: profile ? overviewSummaryQueryKey(currency, previousPeriod(period), scopedProductId, profile, "prev") : ["summary", currency, previousPeriod(period), scopedProductId, "prev"],
    enabled: !!profile && !products.isLoading,
    queryFn: () => loadOverviewSummary(currency, previousPeriod(period), profile!, scopedProductId, getSummary),
  });
  const shareSummary = useQuery({
    queryKey: ["employee-shares", currency, period, shareIds.join("|"), "overview"],
    enabled: summaryScope === "product" && shareIds.length > 0 && !!profile && canAccessOperationsModules(profile.role),
    queryFn: () => listEmployeeCostLines(currency, period, shareIds),
  });
  const names = useMemo(() => new Map((categories.data ?? []).map((category) => [category.id, category.name])), [categories.data]);
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const current = summary.data;
  const prior = previous.data;

  const rows = useMemo(() => {
    const source = (current?.products ?? []).filter((item) => (scopedProductId === "all" || item.productId === scopedProductId) && productName(item.productId).toLowerCase().includes(query.trim().toLowerCase()));
    const value: Record<string, (item: (typeof source)[number]) => number | null> = {
      revenue: (item) => item.revenueMinor,
      expense: (item) => item.expenseMinor,
      net: (item) => item.netContributionMinor,
      ratio: (item) => item.expenseRatioBps,
      margin: (item) => item.marginBps,
      share: (item) => item.revenueContributionBps,
    };
    return [...source].sort((a, b) => {
      if (sort.key === "name") return sort.dir === "asc" ? productName(a.productId).localeCompare(productName(b.productId)) : productName(b.productId).localeCompare(productName(a.productId));
      const delta = (value[sort.key](a) ?? -1) - (value[sort.key](b) ?? -1);
      return sort.dir === "asc" ? delta : -delta;
    });
  }, [current, query, sort, products.data, scopedProductId]);

  const exportAction = useMemo(
    () => ({
      label: "Export CSV",
      onClick: () =>
        exportCsv(`bayiq-overview-${period}.csv`, rows.map((row) => ({
          Product: productName(row.productId),
          Revenue: majorUnits(row.revenueMinor),
          Expenses: majorUnits(row.expenseMinor),
          "Net contribution": majorUnits(row.netContributionMinor),
          "Expense ratio": formatBps(row.expenseRatioBps),
          "Contribution margin": formatBps(row.marginBps),
          "Revenue contribution": formatBps(row.revenueContributionBps),
          Currency: currency,
          Period: period,
        }))),
    }),
    [rows, period, currency, products.data],
  );
  useHeaderAction(exportAction);

  const drill = useQuery({
    queryKey: ["drill", categoryId, currency, period, scopedProductId, products.data?.map((product) => product.id).join("|")],
    enabled: !!categoryId && !!profile,
    queryFn: async () => {
      if (!categoryId || !profile) return [];
      if (categoryId === "employee_costs") {
        if (!canAccessOperationsModules(profile.role)) return [];
        if (canViewSalaries(profile.role) && scopedProductId === "all") {
          const [allocations, employees, commons] = await Promise.all([listAllocations(currency, period), listEmployees(), listCommonEmployeeCosts(currency, period)]);
          const employeeNames = new Map(employees.map((employee) => [employee.id, employee.name]));
          const rows = allocations.flatMap((allocation) =>
            allocation.allocations.filter((slice) => slice.percentBps > 0).map((slice) => ({ label: `${employeeNames.get(allocation.employeeId) ?? "Employee"} · ${productName(slice.productId)}`, amount: slice.amountMinor })),
          );
          for (const team of commons) {
            rows.push(...team.allocations.filter((slice) => slice.percentBps > 0).map((slice) => ({ label: `${team.name} · ${productName(slice.productId)}`, amount: slice.amountMinor })));
          }
          return rows;
        }
        const ids = employeeShareProductIds(profile, scopedProductId);
        if (ids.length === 0) return [{ label: "Individual employee shares are limited to the assigned product team.", amount: 0 }];
        const shares = await listEmployeeCostLines(currency, period, ids);
        return shares.filter((line) => line.amountMinor !== 0).map((line) => ({ label: `${line.name} · ${productName(line.productId)}`, amount: line.amountMinor }));
      }
      if (categoryId === "infrastructure") {
        if (canViewCompanyInfrastructure(profile.role) && company && scopedProductId === "all") {
          const items = await listInfrastructure(currency, period);
          return items.filter((item) => item.status === "posted").map((item) => ({ label: item.name, amount: item.amountMinor }));
        }
        const ids = infrastructureLineProductIds(profile, scopedProductId, (products.data ?? []).map((product) => product.id));
        if (ids.length === 0) return [];
        const items = await listInfrastructureLines(currency, period, ids);
        return items.filter((item) => item.status === "posted" && item.amountMinor !== 0).map((item) => ({ label: `${item.name} · ${productName(item.productId)}`, amount: item.amountMinor }));
      }
      if (categoryId === "marketing_costs") {
        if (company && scopedProductId === "all") {
          const items = await listMarketingCosts(currency, period);
          return items.filter((item) => item.status === "posted").map((item) => ({ label: item.name, amount: item.amountMinor }));
        }
        const ids = scopedProductId === "all" ? profile.productIds : [scopedProductId];
        const items = await listMarketingCostLines(currency, period, ids);
        return items.filter((item) => item.status === "posted" && item.amountMinor !== 0).map((item) => ({ label: item.name, amount: item.amountMinor }));
      }
      if (categoryId === "ai_costs") {
        if (company && scopedProductId === "all") {
          const items = await listAiCosts(currency, period);
          return items.filter((item) => item.status === "posted").map((item) => ({ label: item.platformName || item.name, amount: item.amountMinor }));
        }
        const ids = scopedProductId === "all" ? profile.productIds : [scopedProductId];
        const items = await listAiCostLines(currency, period, ids);
        return items.filter((item) => item.status === "posted" && item.amountMinor !== 0).map((item) => ({ label: item.platformName || item.name, amount: item.amountMinor }));
      }
      if (company && scopedProductId === "all") {
        const items = await listExpenses(currency, period);
        return items.filter((item) => item.status === "posted" && item.categoryId === categoryId).map((item) => ({ label: item.name, amount: item.amountMinor }));
      }
      const ids = scopedProductId === "all" ? profile.productIds : [scopedProductId];
      const items = await listExpenseLines(currency, period, ids);
      return items.filter((item) => item.status === "posted" && item.amountMinor !== 0 && item.categoryId === categoryId).map((item) => ({ label: item.name, amount: item.amountMinor }));
    },
  });

  async function refresh() {
    if (!profile || !canWriteFinancials(profile.role)) return;
    setRefreshing(true);
    setRefreshError("");
    try {
      await recomputePeriod(currency, period);
      await client.invalidateQueries();
    } catch (error) {
      setRefreshError(errorMessage(error));
    } finally {
      setRefreshing(false);
    }
  }

  if (!profile) return null;
  if (summary.isLoading || products.isLoading) return <LoadingBlock />;
  if (summary.error) return <ErrorNote message={errorMessage(summary.error)} />;
  if (!current) {
    return (
      <EmptyState
        title="No summary for this period"
        body="Dashboard figures are calculated from posted financial records. Add revenue or expenses, or calculate the month if records already exist."
        action={canWriteFinancials(profile.role) ? <Button onClick={() => void refresh()} disabled={refreshing}>{refreshing ? "Calculating…" : "Calculate month"}</Button> : undefined}
      />
    );
  }

  const slices = current.expenseByCategory.map((category) => ({ id: category.categoryId, label: categoryLabel(category.categoryId, names), amountMinor: category.amountMinor }));
  const revenueSlices = (current.products ?? [])
    .filter((product) => (scopedProductId === "all" || product.productId === scopedProductId) && product.revenueMinor !== 0)
    .map((product) => ({ id: product.productId, label: productName(product.productId), amountMinor: product.revenueMinor }));
  const infra = { aws: 0, firebase: 0, hosting: 0, other: 0 };
  for (const item of current.infraByCategory) infra[infraGroup(item.category)] += item.amountMinor;
  const priorPending = previous.isPending;
  const moneyDelta = (now: number, then: number | undefined) => (priorPending ? undefined : then == null ? null : percentChangeBps(now, then));
  const rateDelta = (now: number | null, then: number | null | undefined) => (priorPending ? undefined : now == null || then == null ? null : now - then);
  const operatingMinor = current.infrastructureCostMinor + current.otherExpenseMinor + (current.marketingCostMinor ?? 0) + (current.aiCostMinor ?? 0);
  const priorOperating = prior ? prior.infrastructureCostMinor + prior.otherExpenseMinor + (prior.marketingCostMinor ?? 0) + (prior.aiCostMinor ?? 0) : undefined;
  const comparison = `vs ${periodLabel(previousPeriod(period))}`;
  const kpiTooltips = overviewKpiTooltips(overviewKpiScope(company, scopedProductId));
  const visibleTotal = rows.reduce((sum, row) => sum + row.expenseMinor, 0);
  const profitability = [...(current.products ?? [])]
    .filter((product) => scopedProductId === "all" || product.productId === scopedProductId)
    .sort((a, b) => b.netContributionMinor - a.netContributionMinor);
  const alerts = [
    ...(settings.data?.sampleData ? [{ id: "sample", tone: "info" as const, title: "Illustrative sample data", detail: "These figures are not live accounting records." }] : []),
    ...current.reconciliationWarnings.map((warning, index) => ({ id: `recon-${index}`, tone: "warning" as const, title: "Records do not reconcile", detail: warning })),
    ...(current.unallocatedExpenseMinor !== 0 ? [{ id: "unallocated-expense", tone: "warning" as const, title: "Unallocated expenses", detail: `${formatMoney(current.unallocatedExpenseMinor, currency)} is in the company total and not assigned to a product.` }] : []),
    ...(summaryScope === "company" && current.unallocatedEmployeeCostMinor !== 0 ? [{ id: "unallocated-payroll", tone: "warning" as const, title: "Unallocated employee cost", detail: `${formatMoney(current.unallocatedEmployeeCostMinor, currency)} is not allocated to a product.` }] : []),
    ...(current.revenueMinor === 0 ? [{ id: "zero-revenue", tone: "info" as const, title: "No revenue in this period", detail: "Contribution margin and expense-to-revenue stay unavailable until revenue is posted." }] : []),
    ...(current.netContributionMinor < 0 ? [{ id: "negative-net", tone: "warning" as const, title: "Negative net contribution", detail: `${formatMoney(current.netContributionMinor, currency)} for ${periodLabel(period)}.` }] : []),
    ...(current.updatedAt ? [{ id: "updated", tone: "positive" as const, title: "Summary updated", detail: `Figures for ${periodLabel(period)} were last calculated ${new Date(current.updatedAt).toLocaleString()}.` }] : []),
  ];

  function toggleSort(key: string) {
    setSort((currentSort) => ({ key, dir: currentSort.key === key && currentSort.dir === "desc" ? "asc" : "desc" }));
  }

  return (
    <div className="dash-page">
      {settings.data?.sampleData ? (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm leading-6 text-violet-950">
          Illustrative sample data is loaded for development. These figures are not live accounting records.
        </div>
      ) : null}
      {current.reconciliationWarnings.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
          <p className="font-medium">These records do not reconcile.</p>
          <ul className="mt-1 list-disc pl-5">{current.reconciliationWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      ) : null}
      {refreshError ? <ErrorNote message={refreshError} /> : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">

        <KpiCard label="Total revenue" value={formatMoney(current.revenueMinor, currency)} deltaBps={moneyDelta(current.revenueMinor, prior?.revenueMinor)} comparison={comparison} icon={<DollarSign className="size-4" />} tone="blue" tooltip={kpiTooltips.revenue} />
        <KpiCard label="Total expenses" value={formatMoney(current.expenseMinor, currency)} deltaBps={moneyDelta(current.expenseMinor, prior?.expenseMinor)} comparison={comparison} icon={<Receipt className="size-4" />} polarity="lower-better" tone="amber" tooltip={kpiTooltips.expenses} />
        <KpiCard label="Net contribution" value={formatMoney(current.netContributionMinor, currency)} deltaBps={moneyDelta(current.netContributionMinor, prior?.netContributionMinor)} comparison={comparison} icon={<Scale className="size-4" />} tone="teal" valueTone={current.netContributionMinor < 0 ? "negative" : "default"} tooltip={kpiTooltips.net} />
        <KpiCard label="Operating expenses" value={formatMoney(operatingMinor, currency)} deltaBps={moneyDelta(operatingMinor, priorOperating)} comparison={comparison} icon={<Wallet className="size-4" />} polarity="lower-better" tone="slate" tooltip={kpiTooltips.operating} />
        <KpiCard label="Employee costs" value={formatMoney(current.employeeCostMinor, currency)} deltaBps={moneyDelta(current.employeeCostMinor, prior?.employeeCostMinor)} comparison={comparison} icon={<Users className="size-4" />} polarity="lower-better" tone="purple" tooltip={kpiTooltips.employees} />
        <KpiCard label="Contribution margin" value={formatBps(current.marginBps)} deltaBps={rateDelta(current.marginBps, prior?.marginBps)} comparison={comparison} icon={<Percent className="size-4" />} tone="rose" tooltip={kpiTooltips.margin} />
      </section>

      <section className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
        <DashboardPanel title="Revenue by product" description="Share of posted revenue in this period.">
          {revenueSlices.length === 0 ? <EmptyState title="No revenue" body="Product revenue appears here after records are posted." /> : <DonutChart slices={revenueSlices} currency={currency} centerLabel="Revenue" />}
        </DashboardPanel>
        <DashboardPanel title="Expense breakdown" description="Select a category to see the underlying records.">
          {slices.length === 0 ? <EmptyState title="No expenses" body="Expense categories appear here after costs are posted." /> : <DonutChart slices={slices} currency={currency} activeId={categoryId ?? undefined} onSelect={(id) => setCategoryId((currentId) => (currentId === id ? null : id))} />}
          {categoryId ? (
            <div className="mt-4 border-t border-[#E6E8EF] pt-3">
              <h3 className="text-sm font-medium leading-5">{categoryLabel(categoryId, names)}</h3>
              {drill.isLoading ? <p className="dash-muted mt-2">Loading records…</p> : null}
              {drill.data && drill.data.length === 0 ? <p className="dash-muted mt-2">No posted records in this category.</p> : null}
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
                {drill.data?.map((item, index) => (
                  <li key={`${item.label}-${index}`} className="flex justify-between gap-3 text-sm leading-6">
                    <span className="min-w-0 truncate text-[#344054]">{item.label}</span>
                    <span className="shrink-0 tabular-nums">{formatMoney(item.amount, currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </DashboardPanel>
      </section>

      <section className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-4">
        <DashboardPanel title="Employee cost summary">
          {summaryScope === "company" ? (
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <InsightStat label="Total employees" value={String(current.employeeCount)} />
              <InsightStat label="Total employee cost" value={formatMoney(current.totalEmployeeCostMinor, currency)} />
              <InsightStat label="Allocated employee cost" value={formatMoney(current.allocatedEmployeeCostMinor, currency)} />
              <InsightStat label="Unallocated employee cost" value={formatMoney(current.unallocatedEmployeeCostMinor, currency)} />
              <InsightStat label="Allocation completion" value={formatBps(current.allocationCompletionBps)} />
            </dl>
          ) : summaryScope === "product" ? (
            canAccessOperationsModules(profile.role) ? (
              shareSummary.isLoading ? <p className="dash-muted">Loading allocated employee cost…</p> : shareSummary.error ? <ErrorNote message={errorMessage(shareSummary.error)} /> : (
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InsightStat label="People allocated" value={String(new Set((shareSummary.data ?? []).map((line) => line.employeeId)).size)} />
                  <InsightStat label="Allocated employee cost" value={formatMoney((shareSummary.data ?? []).reduce((sum, line) => sum + line.amountMinor, 0), currency)} />
                </dl>
              )
            ) : (
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <InsightStat label="Allocated employee cost" value={formatMoney(current.employeeCostMinor, currency)} />
              </dl>
            )
          ) : (
            <p className="dash-muted">Employee cost summary is available to Admin, HR / Finance, and the assigned product team.</p>
          )}
        </DashboardPanel>
        <DashboardPanel title="Infrastructure cost summary">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <InsightStat label="Total infrastructure" value={formatMoney(current.infrastructureCostMinor, currency)} />
            <InsightStat label="Total marketing" value={formatMoney(current.marketingCostMinor ?? 0, currency)} />
            <InsightStat label="Total AI costs" value={formatMoney(current.aiCostMinor ?? 0, currency)} />
            <InsightStat label="AWS" value={formatMoney(infra.aws, currency)} />
            <InsightStat label="Firebase" value={formatMoney(infra.firebase, currency)} />
            <InsightStat label="Hosting" value={formatMoney(infra.hosting, currency)} />
            <InsightStat label="Other infrastructure" value={formatMoney(infra.other, currency)} />
          </dl>
        </DashboardPanel>
        <DashboardPanel title="Product profitability summary">
          {profitability.length === 0 ? <p className="dash-muted">No product figures for this period.</p> : (
            <ul className="space-y-2">
              {profitability.slice(0, 6).map((product) => (
                <li key={product.productId}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left hover:bg-[#F8F9FC]" onClick={() => { setProductId(product.productId); navigate("/workspace"); }}>
                    <span className="truncate text-sm font-medium leading-5 text-[#6D28D9]">{productName(product.productId)}</span>
                    <span className="shrink-0 text-right">
                      <span className={`block text-sm font-semibold tabular-nums leading-5 ${product.netContributionMinor < 0 ? "text-rose-700" : "text-[#12141A]"}`}>{formatMoney(product.netContributionMinor, currency)}</span>
                      <span className="block text-xs leading-5 text-[#667085]">{formatBps(product.marginBps)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DashboardPanel>
        <DashboardPanel title="Recent financial alerts">
          <AlertList items={alerts} />
        </DashboardPanel>
      </section>

      <DashboardPanel
        title="Product financial performance"
        description={`${periodLabel(period)} · ${currency}`}
        action={<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products" className="dash-control w-full sm:w-56" />}
      >
        <DashboardTable minWidth={860}>
            <thead>
              <tr>
                {[["name", "Product"], ["revenue", "Revenue"], ["expense", "Expenses"], ["net", "Net contribution"], ["ratio", "Expense ratio"], ["margin", "Contribution margin"], ["share", "Revenue contribution"]].map(([key, label]) => (
                  <th key={key} className={key === "name" ? undefined : "num"}>
                    <button type="button" onClick={() => toggleSort(key)}>{label}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.productId} className="hover:bg-[#F8F9FC]">
                  <td>
                    <button type="button" className="font-medium text-[#6D28D9]" onClick={() => { setProductId(row.productId); navigate("/workspace"); }}>
                      {productName(row.productId)}
                    </button>
                  </td>
                  <td className="num">{formatMoney(row.revenueMinor, currency)}</td>
                  <td className="num">{formatMoney(row.expenseMinor, currency)}</td>
                  <td className={`num ${row.netContributionMinor < 0 ? "text-rose-700" : ""}`}>{formatMoney(row.netContributionMinor, currency)}</td>
                  <td className="num">{formatBps(row.expenseRatioBps)}</td>
                  <td className="num">{formatBps(row.marginBps)}</td>
                  <td className="num">{formatBps(row.revenueContributionBps)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#F8F9FC] font-medium">
                <td>Consolidated total</td>
                <td className="num">{formatMoney(rows.reduce((sum, row) => sum + row.revenueMinor, 0), currency)}</td>
                <td className="num">{formatMoney(visibleTotal, currency)}</td>
                <td className="num">{formatMoney(rows.reduce((sum, row) => sum + row.netContributionMinor, 0), currency)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
        </DashboardTable>
        {current.unallocatedExpenseMinor !== 0 ? <p className="dash-muted mt-3">Unallocated expenses of {formatMoney(current.unallocatedExpenseMinor, currency)} are in the company total and not in a product row.</p> : null}
      </DashboardPanel>
    </div>
  );
}
