import { useQuery } from "@tanstack/react-query";
import { DollarSign, Percent, PieChart, Receipt, Scale, Server, Users } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { visibleEmployeeCostDesignation } from "@shared/employee-costs";
import { formatBps, formatMoney, percentChangeBps } from "@shared/money";
import { periodLabel, periodsEnding, previousPeriod } from "@shared/periods";
import { DonutChart, MarginChart, RevenueBars, TrendChart } from "@/components/charts";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { categoryLabel, EMPLOYMENT_LABEL } from "@/lib/labels";
import { canViewCommonHeadcount, canViewProductEmployeeShares, hasCompanyAccess } from "@/lib/permissions";
import { errorMessage } from "@/lib/utils";
import { getSummary, listCategories, listCommonEmployeeCosts, listEmployeeCostLines, listProducts } from "@/services/api";

export default function WorkspacePage() {
  const { profile } = useAuth();
  const { currency, period, productId, setProductId } = useFilters();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const company = profile ? hasCompanyAccess(profile) : false;
  const choices = (products.data ?? []).filter((product) => !product.archived && (company || profile?.productIds.includes(product.id)));
  const selected = choices.some((product) => product.id === productId) ? productId : choices[0]?.id;
  const periods = periodsEnding(period, 12);
  const current = useQuery({ queryKey: ["summary", currency, period, selected], enabled: !!selected, queryFn: () => getSummary(currency, period, selected ?? null) });
  const prior = useQuery({
    queryKey: ["summary", currency, previousPeriod(period), selected, "prev"],
    enabled: !!selected,
    queryFn: () => getSummary(currency, previousPeriod(period), selected ?? null),
  });
  const trend = useQuery({
    queryKey: ["summaries", currency, selected, periods.join("|")],
    enabled: !!selected,
    queryFn: () => Promise.all(periods.map((item) => getSummary(currency, item, selected ?? null))),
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

  const points = periods.map((item, index) => ({
    period: item,
    revenueMinor: trend.data?.[index]?.revenueMinor ?? 0,
    expenseMinor: trend.data?.[index]?.expenseMinor ?? 0,
    netMinor: trend.data?.[index]?.netContributionMinor ?? 0,
    marginBps: trend.data?.[index]?.marginBps ?? null,
  }));
  const slices = summary.expenseByCategory.map((category) => ({ id: category.categoryId, label: categoryLabel(category.categoryId, names), amountMinor: category.amountMinor }));
  const active = summary.expenseByCategory.find((category) => category.categoryId === categoryId);
  const allocated = [...(shares.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const peopleAllocated = new Set(allocated.map((line) => line.employeeId)).size;
  const allocatedCost = allocated.reduce((sum, line) => sum + line.amountMinor, 0);

  return (
    <div className="space-y-5">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {choices.map((product) => (
          <button key={product.id} type="button" onClick={() => setProductId(product.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${product.id === selected ? "bg-[#6D28D9] text-white" : "bg-white text-[#344054] ring-1 ring-[#E6E8EF]"}`}>
            {product.name}
          </button>
        ))}
      </div>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total revenue" value={formatMoney(summary.revenueMinor, currency)} deltaBps={prior.data ? percentChangeBps(summary.revenueMinor, prior.data.revenueMinor) : null} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<DollarSign className="size-4" />} />
        <KpiCard label="Total expenses" value={formatMoney(summary.expenseMinor, currency)} deltaBps={prior.data ? percentChangeBps(summary.expenseMinor, prior.data.expenseMinor) : null} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Receipt className="size-4" />} />
        <KpiCard label="Net contribution" value={formatMoney(summary.netContributionMinor, currency)} deltaBps={prior.data ? percentChangeBps(summary.netContributionMinor, prior.data.netContributionMinor) : null} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Scale className="size-4" />} />
        <KpiCard label="Contribution margin" value={formatBps(summary.marginBps)} deltaBps={summary.marginBps != null && prior.data?.marginBps != null ? summary.marginBps - prior.data.marginBps : null} comparison={`vs ${periodLabel(previousPeriod(period))}`} icon={<Percent className="size-4" />} />
        <KpiCard label="Expense-to-revenue" value={formatBps(summary.expenseRatioBps)} icon={<PieChart className="size-4" />} />
        <KpiCard label="Employee cost" value={formatMoney(summary.employeeCostMinor, currency)} icon={<Users className="size-4" />} />
        <KpiCard label="Infrastructure cost" value={formatMoney(summary.infrastructureCostMinor, currency)} icon={<Server className="size-4" />} />
      </section>
      <section className="grid gap-4 xl:grid-cols-2">
        <Panel title="Revenue vs expenses"><TrendChart points={points} currency={currency} /></Panel>
        <Panel title="Monthly revenue"><RevenueBars points={points} currency={currency} /></Panel>
        <Panel title="Expense composition">
          <DonutChart slices={slices} currency={currency} activeId={categoryId ?? undefined} onSelect={setCategoryId} />
          {active ? <p className="mt-3 text-sm text-[#667085]">{categoryLabel(active.categoryId, names)} · {formatMoney(active.amountMinor, currency)}</p> : null}
        </Panel>
        <Panel title="Contribution margin trend"><MarginChart points={points} /></Panel>
      </section>
      <Panel title="Employee cost shares">
        <p className="mb-3 text-sm text-[#667085]">People with cost allocated to this product. The amount is this product's share, not the person's total cost.</p>
        {!sharesEnabled ? <p className="text-sm text-[#667085]">Individual shares are visible for products assigned to this account.</p> : null}
        {shares.isLoading ? <p className="text-sm text-[#667085]">Loading allocated employees…</p> : null}
        {shares.error ? <ErrorNote message={errorMessage(shares.error)} /> : null}
        {sharesEnabled && !shares.isLoading && !shares.error ? (
          <>
            <dl className="mb-4 grid gap-3 sm:grid-cols-3">
              <ShareStat label="People allocated" value={String(peopleAllocated)} />
              <ShareStat label="Allocated employee cost" value={formatMoney(allocatedCost, currency)} />
              <ShareStat label="Month and currency" value={`${periodLabel(period)} · ${currency}`} />
            </dl>
            {allocated.length === 0 ? <p className="text-sm text-[#667085]">No employee cost is allocated to this product for {periodLabel(period)}.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
                    <tr>{["Employee Name", "Designation", "Employment Status", "Monthly Cost", "Allocation Percentage", "Month"].map((label) => <th key={label} className="px-2 py-2 font-medium">{label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {allocated.map((line) => (
                      <tr key={line.id} className="border-b border-[#F2F4F7]">
                        <td className="px-2 py-2 font-medium">{line.name}</td>
                        <td className="px-2 py-2">{visibleEmployeeCostDesignation(line, showCommonHeadcount, commonHeadcountById) || "—"}</td>
                        <td className="px-2 py-2">{EMPLOYMENT_LABEL[line.employmentStatus]}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatMoney(line.amountMinor, currency)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{Number.isFinite(line.percentBps) ? `${(line.percentBps / 100).toFixed(0)}%` : "—"}</td>
                        <td className="px-2 py-2">{periodLabel(line.financialPeriod)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </Panel>
      <Panel title="Monthly financial records">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>
                {["Month", "Revenue", "Employee cost", "Infrastructure", "Other expenses", "Total expenses", "Net contribution", "Margin"].map((label) => (
                  <th key={label} className="px-2 py-2 font-medium">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((point) => {
                const bucket = trend.data?.[periods.indexOf(point.period)];
                return (
                  <tr key={point.period} className="border-b border-[#F2F4F7]">
                    <td className="px-2 py-2">{periodLabel(point.period)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMoney(point.revenueMinor, currency)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMoney(bucket?.employeeCostMinor ?? 0, currency)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMoney(bucket?.infrastructureCostMinor ?? 0, currency)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMoney(bucket?.otherExpenseMinor ?? 0, currency)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMoney(point.expenseMinor, currency)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMoney(point.netMinor, currency)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatBps(point.marginBps)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ShareStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#E6E8EF] bg-[#F8F9FC] px-4 py-3">
      <dt className="text-xs text-[#667085]">{label}</dt>
      <dd className="mt-1 text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
