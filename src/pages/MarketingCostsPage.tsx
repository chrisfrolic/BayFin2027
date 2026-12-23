import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { formatMoney, minorToInput, parseMoneyToMinor, percentChangeBps } from "@shared/money";
import { MARKETING_TEMPLATE_ROWS, marketingImportKey, parseMarketingImportRows } from "@shared/finance-import";
import { normalizeCostType, normalizeRecurrenceStatus } from "@shared/recurring-expenses";
import { periodLabel, periodsEnding, previousPeriod } from "@shared/periods";
import { COST_TYPES, CURRENCIES, MARKETING_CHANNELS, RECURRENCE_STATUSES, type AllocationMethod, type CostType, type ExpenseType, type MarketingCostRecord, type RecurrenceStatus } from "@shared/types";
import { FinanceImportCard } from "@/components/finance-import";
import { KpiInfo } from "@/components/kpi-card";
import { AllocationEditor, emptyRow, Field, rowsToAllocation, type AllocationRow } from "@/components/forms";
import { AmountBars, DonutChart } from "@/components/charts";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { exportCsv, exportExcel, majorUnits } from "@/lib/export";
import { marketingKpiTooltips } from "@/lib/kpi-tooltips";
import { COST_TYPE_LABEL, MARKETING_CHANNEL_LABEL, RECURRENCE_STATUS_LABEL } from "@/lib/labels";
import { canWriteAssignedFinancials, hasCompanyAccess, isProductHead } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { getSummary, listProducts } from "@/services/api";
import { importMarketingCostRecords, importWrittenCount, listMarketingCategories, listMarketingCostLines, listMarketingCosts, newId, saveMarketingCost, setMarketingRecurrenceStatus, voidMarketingCost } from "@/services/marketing";
import { toast } from "sonner";

const schema = z.object({
  name: z.string().trim().min(2, "Enter a name or campaign name.").max(120),
  categoryId: z.string().min(1, "Choose a category."),
  amount: z.string().min(1, "Enter an amount."),
  currency: z.string().length(3),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  financialPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM."),
  vendor: z.string().max(120),
  description: z.string().max(500),
  notes: z.string().max(500),
  costType: z.enum(COST_TYPES),
  channel: z.enum(MARKETING_CHANNELS),
  recurrenceStartMonth: z.string(),
  recurrenceEndDate: z.string(),
  recurrenceStatus: z.enum(RECURRENCE_STATUSES),
  applyScope: z.enum(["month", "future"]),
});

function addAmount(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function slicesFrom(map: Map<string, number>, label: (id: string) => string) {
  return [...map.entries()].filter(([, amount]) => amount !== 0).sort((a, b) => b[1] - a[1]).map(([id, amountMinor]) => ({ id, label: label(id), amountMinor }));
}

export default function MarketingCostsPage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const company = profile ? hasCompanyAccess(profile) : false;
  const writable = profile ? canWriteAssignedFinancials(profile) : false;
  const productHead = profile ? isProductHead(profile.role) : false;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MarketingCostRecord | null>(null);
  const [confirm, setConfirm] = useState<MarketingCostRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importSummary, setImportSummary] = useState("");
  const [method, setMethod] = useState<AllocationMethod>("percentage");
  const [rows, setRows] = useState<AllocationRow[]>([emptyRow()]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");
  const [costTypeFilter, setCostTypeFilter] = useState("all");
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "marketing"], queryFn: listMarketingCategories });
  const usingParents = company && productId === "all";
  const costs = useQuery({ queryKey: ["marketing-costs", currency, period], enabled: !!profile && (usingParents || productHead), queryFn: () => listMarketingCosts(currency, period) });
  const previousCosts = useQuery({ queryKey: ["marketing-costs", currency, previousPeriod(period)], enabled: !!profile && (usingParents || productHead), queryFn: () => listMarketingCosts(currency, previousPeriod(period)) });
  const trendPeriods = periodsEnding(period, 12);
  const trend = useQuery({
    queryKey: ["marketing-costs-trend", currency, trendPeriods.join("|"), productId, profile?.productIds.join("|")],
    enabled: !!profile,
    queryFn: async () => Promise.all(trendPeriods.map(async (item) => {
      if (usingParents) {
        const records = await listMarketingCosts(currency, item);
        return records.filter((record) => record.status === "posted" && (productId === "all" || record.productIds.includes(productId))).reduce((sum, record) => {
          if (productId === "all") return sum + record.amountMinor;
          return sum + (record.allocations.find((slice) => slice.productId === productId)?.amountMinor ?? 0);
        }, 0);
      }
      const ids = productId === "all" ? profile?.productIds ?? [] : [productId];
      const lines = await listMarketingCostLines(currency, item, ids);
      return lines.filter((line) => line.status === "posted").reduce((sum, line) => sum + line.amountMinor, 0);
    })),
  });
  const lines = useQuery({
    queryKey: ["marketing-cost-lines", currency, period, productId, profile?.productIds.join("|")],
    enabled: !!profile && !usingParents,
    queryFn: () => listMarketingCostLines(currency, period, productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const previousLines = useQuery({
    queryKey: ["marketing-cost-lines", currency, previousPeriod(period), productId, profile?.productIds.join("|")],
    enabled: !!profile && !usingParents,
    queryFn: () => listMarketingCostLines(currency, previousPeriod(period), productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { costType: "one_time" as CostType, currency, financialPeriod: period, name: "", categoryId: "", amount: "", transactionDate: "", vendor: "", description: "", notes: "", channel: "google" as const, recurrenceStartMonth: period, recurrenceEndDate: "", recurrenceStatus: "active" as RecurrenceStatus, applyScope: "month" as const } });
  const watchedCostType = form.watch("costType");
  const watchedPeriod = form.watch("financialPeriod") || period;
  const allocatedCount = rows.filter((row) => row.productId).length;
  const watchedType: ExpenseType = allocatedCount === 0 ? "company" : "shared";
  const summary = useQuery({ queryKey: ["summary", currency, watchedPeriod, "weights"], enabled: open && company, queryFn: () => getSummary(currency, watchedPeriod, null) });
  const weights = (summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) }));
  const categoryName = (id: string) => categories.data?.find((category) => category.id === id)?.name ?? id;
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;

  const scopedParents = useMemo(() => {
    const posted = (costs.data ?? []).filter((record) => record.status === "posted");
    if (productId === "all") return posted;
    return posted.filter((record) => record.productIds.includes(productId));
  }, [costs.data, productId]);

  const tableRows = useMemo(() => {
    const query = search.toLowerCase();
    const matches = (record: { name: string; vendor?: string; description?: string; campaignName?: string; categoryId: string; channel?: string; costType?: string }) => {
      if (categoryFilter !== "all" && record.categoryId !== categoryFilter) return false;
      if (channelFilter !== "all" && record.channel !== channelFilter) return false;
      if (costTypeFilter !== "all" && normalizeCostType(record.costType) !== costTypeFilter) return false;
      return `${record.name} ${record.vendor ?? ""} ${record.description ?? ""} ${record.campaignName ?? ""}`.toLowerCase().includes(query);
    };
    if (usingParents || productHead) {
      const parents = scopedParents.filter(matches);
      if (!productHead) return parents;
      const owned = new Set(parents.map((record) => record.id));
      const shared = (lines.data ?? []).filter((record) => record.status === "posted" && !owned.has(record.marketingCostId || record.expenseId) && matches(record)).map((record) => ({
        ...record,
        id: record.marketingCostId || record.expenseId,
        allocations: [],
        lineIds: [],
        notes: "",
        expenseType: "direct" as const,
        allocationMethod: "direct" as const,
        allocationTotalMinor: record.amountMinor,
        productIds: record.productId ? [record.productId] : [],
        createdBy: "",
        createdAt: "",
        updatedAt: "",
        costType: normalizeCostType(record.costType),
        channel: record.channel,
        campaignName: record.campaignName,
      }));
      return [...parents, ...shared];
    }
    return (lines.data ?? []).filter((record) => record.status === "posted" && matches(record)).map((record) => ({
      ...record,
      allocations: [],
      lineIds: [],
      notes: "",
      expenseType: "direct" as const,
      allocationMethod: "direct" as const,
      allocationTotalMinor: record.amountMinor,
      productIds: record.productId ? [record.productId] : [],
      createdBy: "",
      createdAt: "",
      updatedAt: "",
      costType: normalizeCostType(record.costType),
    }));
  }, [usingParents, productHead, scopedParents, lines.data, search, categoryFilter, channelFilter, costTypeFilter]);

  const analysisRows = usingParents
    ? scopedParents
    : (lines.data ?? []).filter((record) => record.status === "posted");
  const currentTotal = analysisRows.reduce((sum, record) => sum + record.amountMinor, 0);
  const previousTotal = usingParents
    ? (previousCosts.data ?? []).filter((record) => record.status === "posted" && (productId === "all" || record.productIds.includes(productId))).reduce((sum, record) => {
      if (productId === "all") return sum + record.amountMinor;
      return sum + (record.allocations.find((slice) => slice.productId === productId)?.amountMinor ?? 0);
    }, 0)
    : (previousLines.data ?? []).filter((record) => record.status === "posted").reduce((sum, record) => sum + record.amountMinor, 0);
  const recurringTotal = analysisRows.filter((record) => normalizeCostType(record.costType) === "recurring").reduce((sum, record) => sum + record.amountMinor, 0);
  const oneTimeTotal = currentTotal - recurringTotal;
  const categorySpend = new Map<string, number>();
  const productSpend = new Map<string, number>();
  const channelSpend = new Map<string, number>();
  for (const record of analysisRows) {
    addAmount(categorySpend, record.categoryId, record.amountMinor);
    addAmount(channelSpend, record.channel ?? "other", record.amountMinor);
    if ("allocations" in record && record.allocations.length > 0) {
      for (const slice of record.allocations) {
        if (productId !== "all" && slice.productId !== productId) continue;
        addAmount(productSpend, slice.productId, slice.amountMinor);
      }
    } else if ("productId" in record && record.productId) {
      addAmount(productSpend, record.productId, record.amountMinor);
    }
  }

  const pageCount = Math.max(1, Math.ceil(tableRows.length / 25));
  const visible = tableRows.slice(page * 25, page * 25 + 25);
  const exportRows = tableRows.map((record) => ({
    Date: record.transactionDate,
    Name: record.name,
    Category: categoryName(record.categoryId),
    Channel: MARKETING_CHANNEL_LABEL[record.channel ?? "other"],
    Campaign: record.campaignName || "",
    Amount: majorUnits(record.amountMinor),
    Currency: record.currency,
    Product: "productId" in record && record.productId ? productName(record.productId) : "productIds" in record ? record.productIds.map(productName).join(", ") : "",
    Vendor: record.vendor,
    "Cost Type": COST_TYPE_LABEL[normalizeCostType(record.costType)],
    Description: record.description,
  }));

  function start(record?: MarketingCostRecord) {
    setEditing(record ?? null);
    setMethod(record?.allocationMethod && record.allocationMethod !== "direct" ? record.allocationMethod : "percentage");
    setRows(record && record.allocations.length > 0 ? record.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) : [emptyRow()]);
    form.reset({
      name: record?.name || record?.campaignName || "",
      categoryId: record?.categoryId ?? categories.data?.[0]?.id ?? "",
      amount: record ? minorToInput(record.amountMinor) : "",
      currency: record?.currency ?? currency,
      transactionDate: record?.transactionDate ?? `${period}-01`,
      financialPeriod: record?.financialPeriod ?? period,
      vendor: record?.vendor ?? "",
      description: record?.description ?? "",
      notes: record?.notes ?? "",
      costType: normalizeCostType(record?.costType),
      channel: record?.channel ?? "google",
      recurrenceStartMonth: record?.recurrenceStartMonth || record?.financialPeriod || period,
      recurrenceEndDate: record?.recurrenceEndDate ?? "",
      recurrenceStatus: normalizeRecurrenceStatus(record?.recurrenceStatus, normalizeCostType(record?.costType)) || "active",
      applyScope: "month",
    });
    setOpen(true);
  }

  async function submit(values: z.infer<typeof schema>) {
    if (!profile) return;
    try {
      const amountMinor = parseMoneyToMinor(values.amount);
      if (amountMinor === 0) throw new Error("Amount cannot be zero.");
      const expenseType: ExpenseType = allocatedCount === 0 ? "company" : allocatedCount === 1 ? "direct" : "shared";
      if (productHead && expenseType === "company") throw new Error("Allocate this marketing cost to one or more assigned products.");
      const allocations = rowsToAllocation({
        amountMinor,
        expenseType,
        method: expenseType === "direct" ? "direct" : method,
        rows,
        revenueWeights: weights,
      });
      setPending(true);
      await saveMarketingCost({
        id: editing?.id ?? newId("marketing_costs"),
        ...values,
        amountMinor,
        campaignName: values.name,
        expenseType,
        productId: expenseType === "direct" ? allocations[0]?.productId ?? null : null,
        allocations,
        allocationMethod: expenseType === "direct" ? "direct" : method,
        illustrative: editing?.illustrative ?? false,
        createdBy: editing?.createdBy ?? profile.id,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
        status: "posted",
        previousLineIds: editing?.lineIds ?? [],
        costType: values.costType,
        recurrenceStartMonth: values.costType === "recurring" ? values.recurrenceStartMonth || values.financialPeriod : "",
        recurrenceEndDate: values.costType === "recurring" ? values.recurrenceEndDate : "",
        recurrenceStatus: values.costType === "recurring" ? values.recurrenceStatus : undefined,
        recurrenceResumeMonth: editing?.recurrenceResumeMonth ?? "",
        recurringSourceId: editing?.recurringSourceId ?? "",
        applyScope: values.costType === "recurring" && editing ? values.applyScope : "future",
      }, profile.id);
      await client.invalidateQueries();
      toast.success(editing ? "Marketing cost updated" : "Marketing cost added");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function changeRecurrence(record: MarketingCostRecord, status: "active" | "paused" | "stopped") {
    if (!profile) return;
    setPending(true);
    try {
      await setMarketingRecurrenceStatus(record, status, profile.id);
      await client.invalidateQueries();
      toast.success(status === "active" ? "Recurring marketing cost resumed" : status === "paused" ? "Recurring marketing cost paused" : "Recurring marketing cost stopped");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!confirm) return;
    setPending(true);
    try {
      await voidMarketingCost(confirm);
      await client.invalidateQueries();
      toast.success("Marketing cost removed from active totals");
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const parsedImport = parseMarketingImportRows(importRows, products.data ?? [], categories.data ?? [], { period, currency, productId, allowedProductIds: productHead ? profile?.productIds : undefined });

  async function commitImport() {
    if (!profile) return;
    if (parsedImport.errors.length > 0) {
      toast.error("Fix the row errors before importing.");
      return;
    }
    setPending(true);
    let imported = 0;
    let skipped = 0;
    try {
      const currencies = [...new Set(parsedImport.records.map((row) => row.currency))];
      const current = (await Promise.all(currencies.map((item) => listMarketingCosts(item, period)))).flat();
      const seen = new Set(current.map((record) => marketingImportKey(record)));
      const fresh: Omit<MarketingCostRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds">[] = [];
      for (const row of parsedImport.records) {
        const key = marketingImportKey({ ...row, productIds: row.allocations.map((slice) => slice.productId) });
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        fresh.push({
          id: newId("marketing_costs"),
          name: row.name,
          categoryId: row.categoryId,
          amountMinor: row.amountMinor,
          currency: row.currency,
          transactionDate: row.transactionDate,
          financialPeriod: row.financialPeriod,
          vendor: row.vendor,
          productId: row.expenseType === "direct" ? row.allocations[0]?.productId ?? null : null,
          description: row.description,
          expenseType: row.expenseType,
          allocationMethod: row.allocationMethod,
          allocations: row.allocations,
          notes: row.notes,
          illustrative: false,
          createdBy: profile.id,
          createdAt: new Date().toISOString(),
          status: row.status,
          costType: row.costType,
          recurrenceStartMonth: row.recurrenceStartMonth,
          recurrenceEndDate: row.recurrenceEndDate,
          recurrenceStatus: row.costType === "recurring" ? "active" : undefined,
          recurringSourceId: "",
          channel: row.channel,
          campaignName: row.campaignName,
        });
      }
      if (fresh.length > 0) imported = await importMarketingCostRecords(fresh, profile.id);
      await client.invalidateQueries();
      setImportSummary(`Imported ${imported}, skipped ${skipped}, failed 0.`);
      toast.success(`Imported ${imported} marketing costs`);
      setImportRows([]);
    } catch (error) {
      imported = importWrittenCount(error);
      setImportSummary(`Imported ${imported}, skipped ${skipped}, failed ${parsedImport.records.length - imported - skipped}.`);
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!profile) return null;
  if ((usingParents || productHead ? costs.isLoading || (productHead && lines.isLoading) : lines.isLoading) || categories.isLoading) return <LoadingBlock label="Loading marketing costs…" />;
  if (costs.error || lines.error || categories.error) return <ErrorNote message={errorMessage(costs.error ?? lines.error ?? categories.error)} />;
  if (!usingParents && !productHead && (profile.productIds.length === 0) && productId === "all") {
    return <EmptyState title="No assigned products" body="Marketing costs appear here after products are assigned to this account." />;
  }
  const selectable = (products.data ?? []).filter((product) => !product.archived && (!productHead || profile?.productIds.includes(product.id)));
  const growth = percentChangeBps(currentTotal, previousTotal);

  return (
    <div className="space-y-4">
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Total marketing spend" value={formatMoney(currentTotal, currency)} hint={periodLabel(period)} tooltip={marketingKpiTooltips.total} />
        <Stat label="Current month marketing spend" value={formatMoney(currentTotal, currency)} hint={`vs ${formatMoney(previousTotal, currency)} in ${periodLabel(previousPeriod(period))}`} tooltip={marketingKpiTooltips.current} />
        <Stat label="Previous month marketing spend" value={formatMoney(previousTotal, currency)} hint={periodLabel(previousPeriod(period))} tooltip={marketingKpiTooltips.previous} />
        <Stat label="Marketing spend growth" value={growth == null ? "—" : `${growth > 0 ? "+" : ""}${(growth / 100).toFixed(1)}%`} hint={`vs ${periodLabel(previousPeriod(period))}`} tooltip={marketingKpiTooltips.growth} />
        <Stat label="Recurring marketing costs" value={formatMoney(recurringTotal, currency)} hint={periodLabel(period)} tooltip={marketingKpiTooltips.recurring} />
        <Stat label="One-time marketing costs" value={formatMoney(oneTimeTotal, currency)} hint={periodLabel(period)} tooltip={marketingKpiTooltips.oneTime} />
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <Panel title="Marketing spend by category">
          {categorySpend.size === 0 ? <EmptyState title="No category spend" body="Posted marketing costs appear here after they are saved." /> : <DonutChart slices={slicesFrom(categorySpend, categoryName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
        <Panel title="Marketing spend by product">
          {productSpend.size === 0 ? <EmptyState title="No product allocation" body="Allocated marketing costs appear here for the selected month." /> : <DonutChart slices={slicesFrom(productSpend, productName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
        <Panel title="Monthly marketing spend trend">
          <AmountBars points={trendPeriods.map((item, index) => ({ period: item, amountMinor: trend.data?.[index] ?? 0 }))} currency={currency} name="Marketing spend" />
        </Panel>
        <Panel title="Marketing channel breakdown">
          {channelSpend.size === 0 ? <EmptyState title="No channel spend" body="Channel totals use saved marketing cost records." /> : <DonutChart slices={slicesFrom(channelSpend, (id) => MARKETING_CHANNEL_LABEL[id as keyof typeof MARKETING_CHANNEL_LABEL] ?? id)} currency={currency} onSelect={() => undefined} />}
        </Panel>
        <Panel title="Recurring vs one-time costs">
          {currentTotal === 0 ? <EmptyState title="No marketing costs" body="Recurring and one-time totals appear after costs are posted." /> : <DonutChart slices={[{ id: "recurring", label: "Recurring", amountMinor: recurringTotal }, { id: "one_time", label: "One Time", amountMinor: oneTimeTotal }].filter((slice) => slice.amountMinor !== 0)} currency={currency} onSelect={() => undefined} />}
        </Panel>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search marketing costs" className={`${controlClass} max-w-xs`} />
        <select className={`${controlClass} max-w-48`} value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(0); }}>
          <option value="all">All categories</option>
          {(categories.data ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <select className={`${controlClass} max-w-40`} value={channelFilter} onChange={(event) => { setChannelFilter(event.target.value); setPage(0); }}>
          <option value="all">All channels</option>
          {MARKETING_CHANNELS.map((channel) => <option key={channel} value={channel}>{MARKETING_CHANNEL_LABEL[channel]}</option>)}
        </select>
        <select className={`${controlClass} max-w-36`} value={costTypeFilter} onChange={(event) => { setCostTypeFilter(event.target.value); setPage(0); }}>
          <option value="all">All cost types</option>
          {COST_TYPES.map((type) => <option key={type} value={type}>{COST_TYPE_LABEL[type]}</option>)}
        </select>
        <Button variant="secondary" onClick={() => exportCsv(`bayiq-marketing-costs-${period}.csv`, exportRows)}>Export CSV</Button>
        <Button variant="secondary" onClick={() => void exportExcel(`bayiq-marketing-costs-${period}.xlsx`, exportRows, "Marketing Costs")}>Export Excel</Button>
        {writable && (usingParents || productHead) ? <Button onClick={() => start()}>Add marketing cost</Button> : null}
        {writable && !usingParents && !productHead ? <span className="text-sm text-[#667085]">Choose All products to edit shared marketing costs.</span> : null}
        {!writable ? <span className="text-sm text-[#667085]">Read only</span> : null}
      </div>
      {writable ? (
        <FinanceImportCard
          title="Import marketing costs"
          instructions="Columns: Date or Month, Product, Marketing Category, Channel, Campaign, Vendor, Cost Type, Description, Amount, Currency, Payment Status. Cost Type is One Time or Recurring. Use Allocations for shared costs, for example BayEngage 50%; BayRewards 30%; InboxEagle 20%. Rows must match the selected month and product filter."
          templateName="bayiq-marketing-cost-import-template.xlsx"
          templateRows={MARKETING_TEMPLATE_ROWS}
          previewColumns={["Date", "Name", "Category", "Amount", "Currency", "Product"]}
          previewRows={parsedImport.records.map((row) => [row.transactionDate, row.name, categoryName(row.categoryId), majorUnits(row.amountMinor), row.currency, row.allocations.map((slice) => productName(slice.productId)).join(", ")])}
          errors={parsedImport.errors}
          pending={pending}
          onRows={(next) => { setImportRows(next); setImportSummary(""); }}
          onImport={() => void commitImport()}
        />
      ) : null}
      {importSummary ? <p className="text-sm text-[#667085]">{importSummary}</p> : null}
      {visible.length === 0 ? <EmptyState title="No marketing costs in this month" body="Posted marketing costs for the selected period appear here." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Date", "Name", "Category", "Channel", "Amount", "Product", "Vendor", "Cost Type", ""].map((label) => <th key={label} className="px-3 py-3 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={`${record.id}-${"productId" in record ? record.productId : ""}`} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.name}</td>
                  <td className="px-3 py-3">{categoryName(record.categoryId)}</td>
                  <td className="px-3 py-3">{MARKETING_CHANNEL_LABEL[record.channel ?? "other"]}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">{(record.productIds ?? []).length > 0 ? record.productIds.map(productName).join(", ") : "Unallocated"}</td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                  <td className="px-3 py-3">{COST_TYPE_LABEL[normalizeCostType(record.costType)]}{normalizeCostType(record.costType) === "recurring" && "recurrenceStatus" in record && record.recurrenceStatus ? ` · ${RECURRENCE_STATUS_LABEL[normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") || "active"]}` : ""}</td>
                  <td className="px-3 py-3 text-right">
                    {writable && (usingParents || productHead) && "lineIds" in record && (record.lineIds ?? []).length > 0 ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record as MarketingCostRecord)}>Edit</button>
                        {normalizeCostType(record.costType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") === "active" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as MarketingCostRecord, "paused")}>Pause</button> : null}
                        {normalizeCostType(record.costType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") === "paused" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as MarketingCostRecord, "active")}>Resume</button> : null}
                        {normalizeCostType(record.costType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") === "stopped" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as MarketingCostRecord, "active")}>Reactivate</button> : null}
                        {normalizeCostType(record.costType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") !== "stopped" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as MarketingCostRecord, "stopped")}>Stop</button> : null}
                        <button type="button" className="text-rose-700" onClick={() => setConfirm(record as MarketingCostRecord)}>Remove</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={Math.min(page, pageCount - 1)} pageCount={pageCount} total={tableRows.length} onPage={setPage} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editing ? "Edit marketing cost" : "Add marketing cost"} description="Allocate a marketing cost across products. Leave every row blank to keep it unallocated." />
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Name / Campaign Name" error={form.formState.errors.name?.message}><input className={controlClass} {...form.register("name")} /></Field>
              <Field label="Category" error={form.formState.errors.categoryId?.message}>
                <select className={controlClass} {...form.register("categoryId")}>{(categories.data ?? []).filter((category) => category.active).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
              </Field>
              <Field label="Amount" error={form.formState.errors.amount?.message}><input className={controlClass} {...form.register("amount")} /></Field>
              <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              <Field label="Date"><input type="date" className={controlClass} {...form.register("transactionDate")} /></Field>
              <Field label="Financial month"><input type="month" className={controlClass} {...form.register("financialPeriod")} /></Field>
              <Field label="Vendor / Agency"><input className={controlClass} {...form.register("vendor")} /></Field>
              <Field label="Cost type">
                <select className={controlClass} {...form.register("costType")}>{COST_TYPES.map((type) => <option key={type} value={type}>{COST_TYPE_LABEL[type]}</option>)}</select>
              </Field>
              <Field label="Marketing channel">
                <select className={controlClass} {...form.register("channel")}>{MARKETING_CHANNELS.map((channel) => <option key={channel} value={channel}>{MARKETING_CHANNEL_LABEL[channel]}</option>)}</select>
              </Field>
              {watchedCostType === "recurring" ? (
                <>
                  <Field label="Recurrence start month"><input type="month" className={controlClass} {...form.register("recurrenceStartMonth")} /></Field>
                  <Field label="Recurrence end date"><input type="date" className={controlClass} {...form.register("recurrenceEndDate")} /></Field>
                  {editing ? (
                    <Field label="Recurrence status">
                      <select className={controlClass} {...form.register("recurrenceStatus")}>{RECURRENCE_STATUSES.map((status) => <option key={status} value={status}>{RECURRENCE_STATUS_LABEL[status]}</option>)}</select>
                    </Field>
                  ) : null}
                </>
              ) : null}
              {editing && watchedCostType === "recurring" ? (
                <Field label="Apply changes">
                  <select className={controlClass} {...form.register("applyScope")}>
                    <option value="month">This month only</option>
                    <option value="future">This and future months</option>
                  </select>
                </Field>
              ) : null}
              <Field label="Description"><input className={controlClass} {...form.register("description")} /></Field>
              <Field label="Notes"><input className={controlClass} {...form.register("notes")} /></Field>
            </div>
            <AllocationEditor products={selectable} amountMinor={safeMinor(form.watch("amount"))} expenseType={watchedType} method={method} onMethod={setMethod} rows={rows} onRows={setRows} revenueWeights={weights} />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={pending} type="submit">{pending ? "Saving…" : "Save"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!confirm} onOpenChange={(next) => { if (!next) setConfirm(null); }} title="Remove this marketing cost?" description="The record stays in history and drops out of active totals. Product allocations are removed with it." confirmLabel="Remove" destructive pending={pending} onConfirm={() => void remove()} />
    </div>
  );
}

function safeMinor(value: string): number | null {
  try {
    return parseMoneyToMinor(value);
  } catch {
    return null;
  }
}

function Stat({ label, value, hint, tooltip }: { label: string; value: string; hint: string; tooltip: string }) {
  return (
    <article className="rounded-2xl border border-[#E6E8EF] bg-white px-4 py-3">
      <div className="flex items-start gap-1">
        <p className="text-xs font-medium text-[#667085]">{label}</p>
        <KpiInfo label={label} tooltip={tooltip} />
      </div>
      <p className="mt-1 text-xl font-semibold tabular-nums text-[#12141A]">{value}</p>
      <p className="mt-1 text-xs text-[#98A2B3]">{hint}</p>
    </article>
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
