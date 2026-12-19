import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DollarSign, Layers, Percent, PieChart, Receipt, Scale, AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatBps, formatMoney, percentChangeBps } from "@shared/money";
import { financialYearPeriods, periodLabel, periodsBetween, periodsEnding, previousPeriod } from "@shared/periods";
import type { FinancialSummary } from "@shared/types";
import { DonutChart, TrendChart } from "@/components/charts";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { useFilters, useHeaderAction } from "@/context/FilterContext";
import { combineAssigned, emptySummary } from "@/lib/combine";
import { exportCsv, majorUnits } from "@/lib/export";
import { categoryLabel, infraGroup } from "@/lib/labels";
import { canAccessOperationsModules, canViewSalaries, canWriteFinancials, employeeCostSummaryScope, employeeShareProductIds, hasCompanyAccess } from "@/lib/permissions";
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

async function loadScoped(currency: string, period: string, company: boolean, productId: string, productIds: string[]) {
  if (company && productId === "all") return getSummary(currency, period, null);
  if (productId !== "all") return getSummary(currency, period, productId);
  const parts = (await Promise.all(productIds.map((id) => getSummary(currency, period, id)))).filter((item): item is FinancialSummary => item != null);
  return parts.length ? combineAssigned(parts, currency, period) : null;
}

export default function OverviewPage() {
  const { profile } = useAuth();
  const { currency, period, productId, setProductId } = useFilters();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [range, setRange] = useState("12");
  const [customStart, setCustomStart] = useState(periodsEnding(period, 6)[0]);
  const [customEnd, setCustomEnd] = useState(period);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "revenue", dir: "desc" });
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const company = profile ? hasCompanyAccess(profile) : false;
  const summaryScope = profile ? employeeCostSummaryScope(profile, productId) : "hidden";
  const shareIds = profile ? employeeShareProductIds(profile, productId) : [];
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const summary = useQuery({
    queryKey: ["summary", currency, period, company ? productId : profile?.productIds.join("|"), "scope"],
    enabled: !!profile,
    queryFn: () => loadScoped(currency, period, company, productId, profile?.productIds ?? []),
  });
  const previous = useQuery({
    queryKey: ["summary", currency, previousPeriod(period), company ? productId : profile?.productIds.join("|"), "prev"],
    enabled: !!profile,
    queryFn: () => loadScoped(currency, previousPeriod(period), company, productId, profile?.productIds ?? []),
  });
  const chartPeriods = useMemo(() => {
    const startMonth = settings.data?.financialYearStartMonth ?? 1;
    if (range === "6") return periodsEnding(period, 6);
    if (range === "fy") return financialYearPeriods(startMonth, period, "current");
    if (range === "prev") return financialYearPeriods(startMonth, period, "previous");
    if (range === "custom") return customStart <= customEnd ? periodsBetween(customStart, customEnd) : [customEnd];
    return periodsEnding(period, 12);
  }, [range, period, customStart, customEnd, settings.data?.financialYearStartMonth]);
  const trend = useQuery({
    queryKey: ["summaries", currency, chartPeriods.join("|"), company ? productId : profile?.productIds.join("|")],
    enabled: !!profile,
    queryFn: async () => Promise.all(chartPeriods.map((item) => loadScoped(currency, item, company, productId, profile?.productIds ?? []))),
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
    const source = (current?.products ?? []).filter((item) => productName(item.productId).toLowerCase().includes(query.trim().toLowerCase()));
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
  }, [current, query, sort, products.data]);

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
    queryKey: ["drill", categoryId, currency, period, productId],
    enabled: !!categoryId && !!profile,
    queryFn: async () => {
      if (!categoryId || !profile) return [];
      if (categoryId === "employee_costs") {
        if (!canAccessOperationsModules(profile.role)) return [];
        if (canViewSalaries(profile.role) && productId === "all") {
          const [allocations, employees, commons] = await Promise.all([listAllocations(currency, period), listEmployees(), listCommonEmployeeCosts(currency, period)]);
          const employeeNames = new Map(employees.map((employee) => [employee.id, employee.name]));
          const rows = allocations.flatMap((allocation) =>
            allocation.allocations.map((slice) => ({ label: `${employeeNames.get(allocation.employeeId) ?? "Employee"} · ${productName(slice.productId)}`, amount: slice.amountMinor })),
          );
          for (const team of commons) {
            rows.push(...team.allocations.map((slice) => ({ label: `${team.name} · ${productName(slice.productId)}`, amount: slice.amountMinor })));
          }
          return rows;
        }
        const ids = employeeShareProductIds(profile, productId);
        if (ids.length === 0) return [{ label: "Individual employee shares are limited to the assigned product team.", amount: 0 }];
        const shares = await listEmployeeCostLines(currency, period, ids);
        return shares.map((line) => ({ label: `${line.name} · ${productName(line.productId)}`, amount: line.amountMinor }));
      }
      if (categoryId === "infrastructure") {
        if (!canAccessOperationsModules(profile.role)) return [];
        if (company && productId === "all") {
          const items = await listInfrastructure(currency, period);
          return items.filter((item) => item.status === "posted").map((item) => ({ label: item.name, amount: item.amountMinor }));
        }
        const ids = productId === "all" ? profile.productIds : [productId];
        const items = await listInfrastructureLines(currency, period, ids);
        return items.filter((item) => item.status === "posted").map((item) => ({ label: item.name, amount: item.amountMinor }));
      }
      if (company && productId === "all") {
        const items = await listExpenses(currency, period);
        return items.filter((item) => item.status === "posted" && item.categoryId === categoryId).map((item) => ({ label: item.name, amount: item.amountMinor }));
      }
      const ids = productId === "all" ? profile.productIds : [productId];
      const items = await listExpenseLines(currency, period, ids);
      return items.filter((item) => item.status === "posted" && item.categoryId === categoryId).map((item) => ({ label: item.name, amount: item.amountMinor }));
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

  const points = chartPeriods.map((item, index) => {
    const bucket = trend.data?.[index] ?? emptySummary(currency, item);
    return { period: item, revenueMinor: bucket.revenueMinor, expenseMinor: bucket.expenseMinor, netMinor: bucket.netContributionMinor };
  });
  const slices = current.expenseByCategory.map((category) => ({ id: category.categoryId, label: categoryLabel(category.categoryId, names), amountMinor: category.amountMinor }));
  const infra = { aws: 0, firebase: 0, hosting: 0, other: 0 };
  for (const item of current.infraByCategory) infra[infraGroup(item.category)] += item.amountMinor;
  const moneyDelta = (now: number, then: number | undefined) => (then == null ? null : percentChangeBps(now, then));
  const rateDelta = (now: number | null, then: number | null | undefined) => (now == null || then == null ? null : now - then);
  const visibleTotal = rows.reduce((sum, row) => sum + row.expenseMinor, 0);

  function toggleSort(key: string) {
    setSort((currentSort) => ({ key, dir: currentSort.key === key && currentSort.dir === "desc" ? "asc" : "desc" }));
  }

  return (
    <div className="space-y-5">
      {settings.data?.sampleData ? (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-950">
          Illustrative sample data is loaded for development. These figures are not live accounting records.
        </div>
      ) : null}
      {current.reconciliationWarnings.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> These records do not reconcile.</p>
          <ul className="mt-1 list-disc pl-5">{current.reconciliationWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      ) : null}
      {refreshError ? <ErrorNote message={refreshError} /> : null}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard label="Total revenue" value={formatMoney(current.revenueMinor, currency)} deltaBps={moneyDelta(current.revenueMinor, prior?.revenueMinor)} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<DollarSign className="size-4" />} />
        <KpiCard label="Total expenses" value={formatMoney(current.expenseMinor, currency)} deltaBps={moneyDelta(current.expenseMinor, prior?.expenseMinor)} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Receipt className="size-4" />} />
        <KpiCard label="Net contribution" value={formatMoney(current.netContributionMinor, currency)} deltaBps={moneyDelta(current.netContributionMinor, prior?.netContributionMinor)} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Scale className="size-4" />} />
        <KpiCard label="Contribution margin" value={formatBps(current.marginBps)} deltaBps={rateDelta(current.marginBps, prior?.marginBps)} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Percent className="size-4" />} />
        <KpiCard label="Active products" value={String(current.activeProductCount)} deltaBps={prior ? percentChangeBps(current.activeProductCount, prior.activeProductCount) : null} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Layers className="size-4" />} />
        <KpiCard label="Expense-to-revenue ratio" value={formatBps(current.expenseRatioBps)} deltaBps={rateDelta(current.expenseRatioBps, prior?.expenseRatioBps)} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<PieChart className="size-4" />} />
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.9fr)]">
        <div className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Revenue vs expenses</h2>
              <p className="text-sm text-[#667085]">Revenue, expenses, and net contribution.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                ["6", "Last 6 months"],
                ["12", "Last 12 months"],
                ["fy", "Current financial year"],
                ["prev", "Previous financial year"],
                ["custom", "Custom"],
              ].map(([value, label]) => (
                <button key={value} type="button" onClick={() => setRange(value)} className={`rounded-full px-3 py-1 text-xs font-medium ${range === value ? "bg-[#6D28D9] text-white" : "bg-[#F2F4F7] text-[#344054]"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {range === "custom" ? (
            <div className="mb-3 flex gap-2">
              <input type="month" className="h-9 rounded-lg border border-[#D0D5DD] px-2 text-sm" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
              <input type="month" className="h-9 rounded-lg border border-[#D0D5DD] px-2 text-sm" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
            </div>
          ) : null}
          <TrendChart points={points} currency={currency} />
        </div>
        <div className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
          <h2 className="font-semibold">Expense composition</h2>
          <p className="mb-2 text-sm text-[#667085]">Select a category to see the underlying records.</p>
          {slices.length === 0 ? <EmptyState title="No expenses" body="Expense categories appear here after costs are posted." /> : <DonutChart slices={slices} currency={currency} activeId={categoryId ?? undefined} onSelect={(id) => setCategoryId((currentId) => (currentId === id ? null : id))} />}
          {categoryId ? (
            <div className="mt-4 border-t border-[#E6E8EF] pt-3">
              <h3 className="text-sm font-medium">{categoryLabel(categoryId, names)}</h3>
              {drill.isLoading ? <p className="mt-2 text-sm text-[#667085]">Loading records…</p> : null}
              {drill.data && drill.data.length === 0 ? <p className="mt-2 text-sm text-[#667085]">No posted records in this category.</p> : null}
              <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
                {drill.data?.map((item, index) => (
                  <li key={`${item.label}-${index}`} className="flex justify-between gap-3 text-sm">
                    <span className="text-[#344054]">{item.label}</span>
                    <span className="tabular-nums">{formatMoney(item.amount, currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </section>

      <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Product financial performance</h2>
            <p className="text-sm text-[#667085]">{periodLabel(period)} · {currency}</p>
          </div>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products" className="h-10 rounded-lg border border-[#D0D5DD] px-3 text-sm" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>
                {[["name", "Product"], ["revenue", "Revenue"], ["expense", "Expenses"], ["net", "Net contribution"], ["ratio", "Expense ratio"], ["margin", "Contribution margin"], ["share", "Revenue contribution"]].map(([key, label]) => (
                  <th key={key} className="px-2 py-2 font-medium">
                    <button type="button" onClick={() => toggleSort(key)}>{label}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.productId} className="border-b border-[#F2F4F7] hover:bg-[#F8F9FC]">
                  <td className="px-2 py-3">
                    <button type="button" className="font-medium text-[#6D28D9]" onClick={() => { setProductId(row.productId); navigate("/workspace"); }}>
                      {productName(row.productId)}
                    </button>
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">{formatMoney(row.revenueMinor, currency)}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{formatMoney(row.expenseMinor, currency)}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{formatMoney(row.netContributionMinor, currency)}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{formatBps(row.expenseRatioBps)}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{formatBps(row.marginBps)}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{formatBps(row.revenueContributionBps)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#F8F9FC] font-medium">
                <td className="px-2 py-3">Consolidated total</td>
                <td className="px-2 py-3 text-right tabular-nums">{formatMoney(rows.reduce((sum, row) => sum + row.revenueMinor, 0), currency)}</td>
                <td className="px-2 py-3 text-right tabular-nums">{formatMoney(visibleTotal, currency)}</td>
                <td className="px-2 py-3 text-right tabular-nums">{formatMoney(rows.reduce((sum, row) => sum + row.netContributionMinor, 0), currency)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
        {current.unallocatedExpenseMinor !== 0 ? <p className="mt-3 text-sm text-[#667085]">Unallocated expenses of {formatMoney(current.unallocatedExpenseMinor, currency)} are in the company total and not in a product row.</p> : null}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
          <h2 className="font-semibold">Employee cost summary</h2>
          {summaryScope === "company" ? (
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
              <Stat label="Total employees" value={String(current.employeeCount)} />
              <Stat label="Total employee cost" value={formatMoney(current.totalEmployeeCostMinor, currency)} />
              <Stat label="Allocated employee cost" value={formatMoney(current.allocatedEmployeeCostMinor, currency)} />
              <Stat label="Unallocated employee cost" value={formatMoney(current.unallocatedEmployeeCostMinor, currency)} />
              <Stat label="Allocation completion" value={formatBps(current.allocationCompletionBps)} />
            </dl>
          ) : summaryScope === "product" ? (
            canAccessOperationsModules(profile.role) ? (
              shareSummary.isLoading ? <p className="mt-3 text-sm text-[#667085]">Loading allocated employee cost…</p> : shareSummary.error ? <div className="mt-3"><ErrorNote message={errorMessage(shareSummary.error)} /></div> : (
                <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                  <Stat label="People allocated" value={String(new Set((shareSummary.data ?? []).map((line) => line.employeeId)).size)} />
                  <Stat label="Allocated employee cost" value={formatMoney((shareSummary.data ?? []).reduce((sum, line) => sum + line.amountMinor, 0), currency)} />
                </dl>
              )
            ) : (
              <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                <Stat label="Allocated employee cost" value={formatMoney(current.employeeCostMinor, currency)} />
              </dl>
            )
          ) : (
            <p className="mt-3 text-sm leading-6 text-[#667085]">Employee cost summary is available to Admin, HR / Finance, and the assigned product team.</p>
          )}
        </div>
        <div className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
          <h2 className="font-semibold">Infrastructure cost summary</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <Stat label="Total infrastructure" value={formatMoney(current.infrastructureCostMinor, currency)} />
            <Stat label="AWS" value={formatMoney(infra.aws, currency)} />
            <Stat label="Firebase" value={formatMoney(infra.firebase, currency)} />
            <Stat label="Hosting" value={formatMoney(infra.hosting, currency)} />
            <Stat label="Other infrastructure" value={formatMoney(infra.other, currency)} />
          </dl>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[#667085]">{label}</dt>
      <dd className="mt-1 text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
