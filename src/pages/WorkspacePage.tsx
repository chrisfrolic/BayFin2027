import { useQuery } from "@tanstack/react-query";
import { DollarSign, Megaphone, Percent, Receipt, Scale, Server, Sparkles, Users, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { visibleEmployeeCostDesignation } from "@shared/employee-costs";
import { formatBps, formatMoney, percentChangeBps } from "@shared/money";
import { periodLabel, previousPeriod, reportingPeriodsAscending } from "@shared/periods";
import { DonutChart, NetTrendChart, RevenueExpenseTrendChart } from "@/components/charts";
import { CategoryShareTable, DashboardPanel, DashboardTable, InsightStat } from "@/components/dashboard";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { workspaceKpiTooltips } from "@/lib/kpi-tooltips";
import { infrastructureCategoryKey, infrastructureCategoryLabel } from "@shared/infrastructure-categories";
import { categoryLabel, EMPLOYMENT_LABEL } from "@/lib/labels";
import { canViewCommonHeadcount, canViewProductEmployeeShares, hasCompanyAccess } from "@/lib/permissions";
import { errorMessage } from "@/lib/utils";
import { getSummary, getSummaryIfPresent, listCategories, listCommonEmployeeCosts, listEmployeeCostLines, listInfrastructureCategories, listProducts } from "@/services/api";

export default function WorkspacePage() {
  const { profile } = useAuth();
  const { currency, period, productId, setProductId } = useFilters();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const infrastructureCategories = useQuery({ queryKey: ["categories", "infrastructure"], queryFn: listInfrastructureCategories });
  const company = profile ? hasCompanyAccess(profile) : false;
  const choices = (products.data ?? []).filter((product) => !product.archived && (company || profile?.productIds.includes(product.id)));
  const selected = choices.some((product) => product.id === productId) ? productId : choices[0]?.id;
  const chartPeriods = reportingPeriodsAscending(period);
  const current = useQuery({ queryKey: ["summary", currency, period, selected], enabled: !!selected, queryFn: () => getSummary(currency, period, selected ?? null) });
  const prior = useQuery({
    queryKey: ["summary", currency, previousPeriod(period), selected, "prev"],
    enabled: !!selected,
    queryFn: () => getSummary(currency, previousPeriod(period), selected ?? null),
  });
  const trend = useQuery({
    queryKey: ["summaries", currency, selected, chartPeriods.join("|")],
    enabled: !!selected,
    queryFn: () => Promise.all(chartPeriods.map((item) => getSummaryIfPresent(currency, item, selected ?? null))),
  });
  const names = useMemo(() => new Map((categories.data ?? []).map((category) => [category.id, category.name])), [categories.data]);
  const sharesEnabled = !!profile && !!selected && canViewProductEmployeeShares(profile, selected);
  const shareIds = sharesEnabled && selected ? [selected] : [];
  const shares = useQuery({
    queryKey: ["employee-shares", currency, period, shareIds.join("|"), "workspace"],
    enabled: sharesEnabled,
    queryFn: () => listEmployeeCostLines(currency, period, shareIds),
  });
  const showCommonHeadcount = profile ? canViewCommonHeadcount(profile.role) : false;
  const commons = useQuery({
    queryKey: ["common-employees", currency, period],
    enabled: sharesEnabled && showCommonHeadcount,
    queryFn: () => listCommonEmployeeCosts(currency, period),
  });
  const commonHeadcountById = useMemo(
    () => new Map((commons.data ?? []).map((team) => [team.id, team.headcount])),
    [commons.data],
  );

  if (!profile) return null;
  if (products.isLoading) return <LoadingBlock />;
  if (!selected) return <EmptyState title="No product assigned" body="Ask an administrator to assign a product before opening a workspace." />;
  if (current.isLoading) return <LoadingBlock />;
  if (current.error) return <ErrorNote message={errorMessage(current.error)} />;
  const summary = current.data;
  if (!summary) return <EmptyState title="No figures yet" body="This product has no calculated summary for the selected month." />;

  const summaryFor = (item: string) => trend.data?.[chartPeriods.indexOf(item)];
  const points = chartPeriods.map((item) => ({
    period: item,
    revenueMinor: summaryFor(item)?.revenueMinor ?? 0,
    expenseMinor: summaryFor(item)?.expenseMinor ?? 0,
    netMinor: summaryFor(item)?.netContributionMinor ?? 0,
    marginBps: summaryFor(item)?.marginBps ?? null,
  }));
  const chartPoints = chartPeriods.map((item) => {
    const record = summaryFor(item);
    return {
      period: item,
      revenueMinor: record?.revenueMinor ?? 0,
      expenseMinor: record?.expenseMinor ?? 0,
      netMinor: record?.netContributionMinor ?? 0,
      recorded: record != null,
    };
  });
  const chartHasData = chartPoints.some((point) => point.recorded);
  const slices = summary.expenseByCategory.map((category) => ({ id: category.categoryId, label: categoryLabel(category.categoryId, names), amountMinor: category.amountMinor }));
  const active = summary.expenseByCategory.find((category) => category.categoryId === categoryId);
  const infraTotals = new Map<string, number>();
  for (const category of summary.infraByCategory) {
    const key = infrastructureCategoryKey(category.category);
    infraTotals.set(key, (infraTotals.get(key) ?? 0) + category.amountMinor);
  }
  const infraSlices = [...infraTotals.entries()].map(([id, amountMinor]) => ({
    id,
    label: infrastructureCategoryLabel(id, infrastructureCategories.data ?? []),
    amountMinor,
  }));
  const allocated = [...(shares.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const employeeSlices = allocated.map((line) => ({ id: line.id, label: line.name, amountMinor: line.amountMinor }));
  const peopleAllocated = new Set(allocated.map((line) => line.employeeId)).size;
  const allocatedCost = allocated.reduce((sum, line) => sum + line.amountMinor, 0);
  const comparison = `vs ${periodLabel(previousPeriod(period))}`;
  const priorPending = prior.isPending;
  const moneyDelta = (now: number, then: number | undefined) => (priorPending ? undefined : then == null ? null : percentChangeBps(now, then));
  const rateDelta = (now: number | null, then: number | null | undefined) => (priorPending ? undefined : now == null || then == null ? null : now - then);
  const selectedName = choices.find((product) => product.id === selected)?.name ?? "Product";

  return (
    <div className="dash-page">
      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {choices.map((product) => (
          <button key={product.id} type="button" onClick={() => setProductId(product.id)} className={`h-10 shrink-0 rounded-lg px-3 text-sm font-medium ${product.id === selected ? "bg-[#6D28D9] text-white" : "border border-[#E6E8EF] bg-white text-[#344054]"}`}>
            {product.name}
          </button>
        ))}
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Product revenue" value={formatMoney(summary.revenueMinor, currency)} deltaBps={moneyDelta(summary.revenueMinor, prior.data?.revenueMinor)} comparison={comparison} icon={<DollarSign className="size-4" />} tone="blue" tooltip={workspaceKpiTooltips.revenue} />
        <KpiCard label="Employee cost allocation" value={formatMoney(summary.employeeCostMinor, currency)} deltaBps={moneyDelta(summary.employeeCostMinor, prior.data?.employeeCostMinor)} comparison={comparison} icon={<Users className="size-4" />} polarity="lower-better" tone="purple" tooltip={workspaceKpiTooltips.employees} />
        <KpiCard label="Infrastructure costs" value={formatMoney(summary.infrastructureCostMinor, currency)} deltaBps={moneyDelta(summary.infrastructureCostMinor, prior.data?.infrastructureCostMinor)} comparison={comparison} icon={<Server className="size-4" />} polarity="lower-better" tone="teal" tooltip={workspaceKpiTooltips.infrastructure} />
        <KpiCard label="Marketing costs" value={formatMoney(summary.marketingCostMinor ?? 0, currency)} deltaBps={moneyDelta(summary.marketingCostMinor ?? 0, prior.data?.marketingCostMinor)} comparison={comparison} icon={<Megaphone className="size-4" />} polarity="lower-better" tone="purple" tooltip={workspaceKpiTooltips.marketing} />
        <KpiCard label="AI costs" value={formatMoney(summary.aiCostMinor ?? 0, currency)} deltaBps={moneyDelta(summary.aiCostMinor ?? 0, prior.data?.aiCostMinor)} comparison={comparison} icon={<Sparkles className="size-4" />} polarity="lower-better" tone="purple" tooltip={workspaceKpiTooltips.ai} />
        <KpiCard label="Other expenses" value={formatMoney(summary.otherExpenseMinor, currency)} deltaBps={moneyDelta(summary.otherExpenseMinor, prior.data?.otherExpenseMinor)} comparison={comparison} icon={<Wallet className="size-4" />} polarity="lower-better" tone="slate" tooltip={workspaceKpiTooltips.other} />
        <KpiCard label="Total expenses" value={formatMoney(summary.expenseMinor, currency)} deltaBps={moneyDelta(summary.expenseMinor, prior.data?.expenseMinor)} comparison={comparison} icon={<Receipt className="size-4" />} polarity="lower-better" tone="amber" tooltip={workspaceKpiTooltips.expenses} />
        <KpiCard label="Net contribution" value={formatMoney(summary.netContributionMinor, currency)} deltaBps={moneyDelta(summary.netContributionMinor, prior.data?.netContributionMinor)} comparison={comparison} icon={<Scale className="size-4" />} tone="teal" valueTone={summary.netContributionMinor < 0 ? "negative" : "default"} tooltip={workspaceKpiTooltips.net} />
        <KpiCard label="Contribution margin" value={formatBps(summary.marginBps)} deltaBps={rateDelta(summary.marginBps, prior.data?.marginBps)} comparison={comparison} icon={<Percent className="size-4" />} tone="rose" tooltip={workspaceKpiTooltips.margin} />
      </section>

      <section className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
        <DashboardPanel title="Monthly revenue and expense trend" description={`${selectedName} : From Dec 2026. Revenue and allocated employee, infrastructure, marketing, AI, and other costs.`}>
          {trend.isLoading ? <RevenueExpenseTrendChart points={[]} currency={currency} loading /> : null}
          {trend.error ? <ErrorNote message={errorMessage(trend.error)} /> : null}
          {!trend.isLoading && !trend.error && !chartHasData ? <p className="dash-muted flex h-64 items-center justify-center">No data available</p> : null}
          {!trend.isLoading && !trend.error && chartHasData ? <RevenueExpenseTrendChart points={chartPoints} currency={currency} /> : null}
        </DashboardPanel>
        <DashboardPanel title="Net contribution trend" description="Revenue minus allocated product costs, from Dec 2026.">
          {trend.isLoading ? <p className="dash-muted flex h-64 items-center justify-center">Loading financial data…</p> : null}
          {trend.error ? <ErrorNote message={errorMessage(trend.error)} /> : null}
          {!trend.isLoading && !trend.error && !chartHasData ? <p className="dash-muted flex h-64 items-center justify-center">No data available</p> : null}
          {!trend.isLoading && !trend.error && chartHasData ? <NetTrendChart points={chartPoints} currency={currency} /> : null}
        </DashboardPanel>
      </section>

      <section className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        <DashboardPanel title="Employee cost breakdown" description="Allocated shares for this product. Totals are not full salaries.">
          {!sharesEnabled ? <p className="dash-muted">Named shares stay with Admin, HR / Finance, and assigned Product Heads. This view shows the product total only.</p> : null}
          {shares.isLoading ? <p className="dash-muted">Loading allocated employees…</p> : null}
          {shares.error ? <ErrorNote message={errorMessage(shares.error)} /> : null}
          {sharesEnabled && !shares.isLoading && !shares.error ? (
            employeeSlices.length === 0 ? <p className="dash-muted">No employee cost is allocated to this product for {periodLabel(period)}.</p> : <DonutChart slices={employeeSlices} currency={currency} centerLabel="Allocated" />
          ) : null}
          {!sharesEnabled ? (
            <dl className="mt-3 grid grid-cols-1 gap-3">
              <InsightStat label="Allocated employee cost" value={formatMoney(summary.employeeCostMinor, currency)} />
            </dl>
          ) : null}
        </DashboardPanel>
        <DashboardPanel title="Infrastructure cost breakdown" description="This product's allocated infrastructure share.">
          {infraSlices.length === 0 ? <p className="dash-muted">No infrastructure cost is allocated to this product for {periodLabel(period)}.</p> : <DonutChart slices={infraSlices} currency={currency} centerLabel="Infra" />}
        </DashboardPanel>
        <DashboardPanel title="Expense category breakdown" description="Employee, infrastructure, and other allocated costs.">
          {slices.length === 0 ? <p className="dash-muted">No expenses for this product in {periodLabel(period)}.</p> : <DonutChart slices={slices} currency={currency} activeId={categoryId ?? undefined} onSelect={(id) => setCategoryId((currentId) => (currentId === id ? null : id))} />}
          {active ? <p className="dash-muted mt-3">{categoryLabel(active.categoryId, names)} · {formatMoney(active.amountMinor, currency)}</p> : null}
        </DashboardPanel>
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <DashboardPanel title="Employee cost shares" description="People with cost allocated to this product. The amount is this product's share, not the person's total cost.">
          {!sharesEnabled ? <p className="dash-muted">Named shares stay with Admin, HR / Finance, and assigned Product Heads. This view shows the product total only.</p> : null}
          {shares.isLoading ? <p className="dash-muted">Loading allocated employees…</p> : null}
          {shares.error ? <ErrorNote message={errorMessage(shares.error)} /> : null}
          {sharesEnabled && !shares.isLoading && !shares.error ? (
            <>
              <dl className="mb-4 grid gap-3 sm:grid-cols-3">
                <InsightStat label="People allocated" value={String(peopleAllocated)} />
                <InsightStat label="Allocated employee cost" value={formatMoney(allocatedCost, currency)} />
                <InsightStat label="Month and currency" value={`${periodLabel(period)} · ${currency}`} />
              </dl>
              {allocated.length === 0 ? <p className="dash-muted">No employee cost is allocated to this product for {periodLabel(period)}.</p> : (
                <DashboardTable minWidth={760}>
                    <thead>
                      <tr>
                        <th>Employee Name</th>
                        <th>Designation</th>
                        <th>Employment Status</th>
                        <th className="num">Allocated share</th>
                        <th>Month</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allocated.map((line) => (
                        <tr key={line.id}>
                          <td className="font-medium">{line.name}</td>
                          <td>{visibleEmployeeCostDesignation(line, showCommonHeadcount, commonHeadcountById) || "—"}</td>
                          <td>{EMPLOYMENT_LABEL[line.employmentStatus]}</td>
                          <td className="num">{formatMoney(line.amountMinor, currency)}</td>
                          <td>{periodLabel(line.financialPeriod)}</td>
                        </tr>
                      ))}
                    </tbody>
                </DashboardTable>
              )}
            </>
          ) : null}
        </DashboardPanel>
        <DashboardPanel title="Top expense categories">
          <CategoryShareTable rows={slices} currency={currency} priorRows={prior.data?.expenseByCategory.map((category) => ({ id: category.categoryId, amountMinor: category.amountMinor }))} />
        </DashboardPanel>
      </section>

      <DashboardPanel title="Monthly financial records">
        <DashboardTable minWidth={960}>
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Revenue</th>
                <th className="num">Employee cost</th>
                <th className="num">Infrastructure</th>
                <th className="num">Marketing</th>
                <th className="num">AI</th>
                <th className="num">Other expenses</th>
                <th className="num">Total expenses</th>
                <th className="num">Net contribution</th>
                <th className="num">Margin</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => {
                const bucket = summaryFor(point.period);
                return (
                  <tr key={point.period}>
                    <td>{periodLabel(point.period)}</td>
                    <td className="num">{formatMoney(point.revenueMinor, currency)}</td>
                    <td className="num">{formatMoney(bucket?.employeeCostMinor ?? 0, currency)}</td>
                    <td className="num">{formatMoney(bucket?.infrastructureCostMinor ?? 0, currency)}</td>
                    <td className="num">{formatMoney(bucket?.marketingCostMinor ?? 0, currency)}</td>
                    <td className="num">{formatMoney(bucket?.aiCostMinor ?? 0, currency)}</td>
                    <td className="num">{formatMoney(bucket?.otherExpenseMinor ?? 0, currency)}</td>
                    <td className="num">{formatMoney(point.expenseMinor, currency)}</td>
                    <td className={`num ${point.netMinor < 0 ? "text-rose-700" : ""}`}>{formatMoney(point.netMinor, currency)}</td>
                    <td className="num">{formatBps(point.marginBps)}</td>
                  </tr>
                );
              })}
            </tbody>
        </DashboardTable>
      </DashboardPanel>
    </div>
  );
}
