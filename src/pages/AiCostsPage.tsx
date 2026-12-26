import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { aiCostTypeFromBilling, isKnownAiProvider, normalizeAiBillingPeriod, normalizeAiBillingType, normalizeAiProvider } from "@shared/ai-costs";
import { formatMoney, minorToInput, parseMoneyToMinor, percentChangeBps } from "@shared/money";
import { normalizeRecurrenceStatus } from "@shared/recurring-expenses";
import { periodLabel, previousPeriod } from "@shared/periods";
import { AI_BILLING_PERIODS, AI_BILLING_TYPES, AI_PROVIDERS, CURRENCIES, RECURRENCE_STATUSES, type AiBillingType, type AiCostRecord, type AllocationMethod, type ExpenseType, type RecurrenceStatus } from "@shared/types";
import { KpiInfo } from "@/components/kpi-card";
import { AllocationEditor, emptyRow, Field, rowsToAllocation, type AllocationRow } from "@/components/forms";
import { DonutChart } from "@/components/charts";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { exportExcel, majorUnits } from "@/lib/export";
import { aiKpiTooltips } from "@/lib/kpi-tooltips";
import { AI_BILLING_PERIOD_LABEL, AI_BILLING_TYPE_LABEL, RECURRENCE_STATUS_LABEL } from "@/lib/labels";
import { canWriteAssignedFinancials, hasCompanyAccess, isProductHead } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { getSummary, listProducts } from "@/services/api";
import { listAiCategories, listAiCostLines, listAiCosts, newId, saveAiCost, setAiRecurrenceStatus, voidAiCost } from "@/services/ai-costs";
import { toast } from "sonner";

const schema = z.object({
  platformName: z.string().trim().min(2, "Enter a platform name.").max(120),
  providerChoice: z.string().min(1, "Choose an AI provider."),
  customProvider: z.string().max(80),
  categoryId: z.string().min(1, "Choose a category."),
  amount: z.string().min(1, "Enter an amount."),
  currency: z.string().length(3),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  financialPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM."),
  vendor: z.string().max(120),
  notes: z.string().max(500),
  billingType: z.enum(AI_BILLING_TYPES),
  billingPeriod: z.enum(AI_BILLING_PERIODS),
  recurrenceStartMonth: z.string(),
  recurrenceEndDate: z.string(),
  recurrenceStatus: z.enum(RECURRENCE_STATUSES),
  applyScope: z.enum(["month", "future"]),
}).superRefine((values, ctx) => {
  if (values.providerChoice === "Other" && values.customProvider.trim().length < 2) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["customProvider"], message: "Enter a provider name." });
  }
});

function addAmount(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function slicesFrom(map: Map<string, number>, label: (id: string) => string) {
  return [...map.entries()].filter(([, amount]) => amount !== 0).sort((a, b) => b[1] - a[1]).map(([id, amountMinor]) => ({ id, label: label(id), amountMinor }));
}

function allocationLabel(record: { allocations?: { productId: string; percentBps: number }[]; productIds?: string[]; productId?: string | null }, productName: (id: string) => string): string {
  if (record.allocations && record.allocations.length > 0) {
    return record.allocations.map((slice) => `${productName(slice.productId)} ${(slice.percentBps / 100).toFixed(0)}%`).join(", ");
  }
  if ((record.productIds ?? []).length > 0) return record.productIds!.map(productName).join(", ");
  if (record.productId) return productName(record.productId);
  return "Unallocated";
}

export default function AiCostsPage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const company = profile ? hasCompanyAccess(profile) : false;
  const writable = profile ? canWriteAssignedFinancials(profile) : false;
  const productHead = profile ? isProductHead(profile.role) : false;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AiCostRecord | null>(null);
  const [confirm, setConfirm] = useState<AiCostRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [method, setMethod] = useState<AllocationMethod>("percentage");
  const [rows, setRows] = useState<AllocationRow[]>([emptyRow()]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [billingTypeFilter, setBillingTypeFilter] = useState("all");
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "ai"], queryFn: listAiCategories });
  const usingParents = company && productId === "all";
  const costs = useQuery({ queryKey: ["ai-costs", currency, period], enabled: !!profile && (usingParents || productHead), queryFn: () => listAiCosts(currency, period) });
  const previousCosts = useQuery({ queryKey: ["ai-costs", currency, previousPeriod(period)], enabled: !!profile && (usingParents || productHead), queryFn: () => listAiCosts(currency, previousPeriod(period)) });
  const lines = useQuery({
    queryKey: ["ai-cost-lines", currency, period, productId, profile?.productIds.join("|")],
    enabled: !!profile && !usingParents,
    queryFn: () => listAiCostLines(currency, period, productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const previousLines = useQuery({
    queryKey: ["ai-cost-lines", currency, previousPeriod(period), productId, profile?.productIds.join("|")],
    enabled: !!profile && !usingParents,
    queryFn: () => listAiCostLines(currency, previousPeriod(period), productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      platformName: "",
      providerChoice: "OpenAI",
      customProvider: "",
      categoryId: "",
      amount: "",
      currency,
      transactionDate: "",
      financialPeriod: period,
      vendor: "",
      notes: "",
      billingType: "one_time" as AiBillingType,
      billingPeriod: "one_time" as const,
      recurrenceStartMonth: period,
      recurrenceEndDate: "",
      recurrenceStatus: "active" as RecurrenceStatus,
      applyScope: "month" as const,
    },
  });
  const watchedBillingType = form.watch("billingType");
  const watchedProvider = form.watch("providerChoice");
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
    const matches = (record: { name: string; vendor?: string; notes?: string; platformName?: string; provider?: string; categoryId: string; billingType?: string }) => {
      if (categoryFilter !== "all" && record.categoryId !== categoryFilter) return false;
      if (providerFilter !== "all" && normalizeAiProvider(record.provider) !== providerFilter) return false;
      if (billingTypeFilter !== "all" && normalizeAiBillingType(record.billingType) !== billingTypeFilter) return false;
      return `${record.name} ${record.vendor ?? ""} ${record.notes ?? ""} ${record.platformName ?? ""} ${record.provider ?? ""}`.toLowerCase().includes(query);
    };
    if (usingParents || productHead) {
      const parents = scopedParents.filter(matches);
      if (!productHead) return parents;
      const owned = new Set(parents.map((record) => record.id));
      const shared = (lines.data ?? []).filter((record) => record.status === "posted" && !owned.has(record.aiCostId || record.expenseId) && matches(record)).map((record) => ({
        ...record,
        id: record.aiCostId || record.expenseId,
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
        billingType: normalizeAiBillingType(record.billingType),
        billingPeriod: normalizeAiBillingPeriod(record.billingPeriod, normalizeAiBillingType(record.billingType)),
        costType: aiCostTypeFromBilling(normalizeAiBillingType(record.billingType)),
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
      billingType: normalizeAiBillingType(record.billingType),
      billingPeriod: normalizeAiBillingPeriod(record.billingPeriod, normalizeAiBillingType(record.billingType)),
      costType: aiCostTypeFromBilling(normalizeAiBillingType(record.billingType)),
    }));
  }, [usingParents, productHead, scopedParents, lines.data, search, categoryFilter, providerFilter, billingTypeFilter]);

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
  const recurringTotal = analysisRows.filter((record) => normalizeAiBillingType(record.billingType) === "recurring").reduce((sum, record) => sum + record.amountMinor, 0);
  const oneTimeTotal = analysisRows.filter((record) => normalizeAiBillingType(record.billingType) === "one_time").reduce((sum, record) => sum + record.amountMinor, 0);
  const categorySpend = new Map<string, number>();
  const productSpend = new Map<string, number>();
  for (const record of analysisRows) {
    addAmount(categorySpend, record.categoryId, record.amountMinor);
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
    Provider: record.provider || "",
    Platform: record.platformName || record.name,
    Category: categoryName(record.categoryId),
    Amount: majorUnits(record.amountMinor),
    Currency: record.currency,
    "Billing Type": AI_BILLING_TYPE_LABEL[normalizeAiBillingType(record.billingType)],
    "Billing Period": AI_BILLING_PERIOD_LABEL[normalizeAiBillingPeriod(record.billingPeriod, normalizeAiBillingType(record.billingType))],
    Product: allocationLabel(record, productName),
    Vendor: record.vendor,
    Notes: "notes" in record ? record.notes : "",
  }));

  function start(record?: AiCostRecord) {
    setEditing(record ?? null);
    setMethod(record?.allocationMethod && record.allocationMethod !== "direct" ? record.allocationMethod : "percentage");
    setRows(record && record.allocations.length > 0 ? record.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) : [emptyRow()]);
    const provider = normalizeAiProvider(record?.provider ?? "OpenAI");
    const known = isKnownAiProvider(provider);
    form.reset({
      platformName: record?.platformName || record?.name || "",
      providerChoice: known ? provider : "Other",
      customProvider: known ? "" : provider,
      categoryId: record?.categoryId ?? categories.data?.[0]?.id ?? "",
      amount: record ? minorToInput(record.amountMinor) : "",
      currency: record?.currency ?? currency,
      transactionDate: record?.transactionDate ?? `${period}-01`,
      financialPeriod: record?.financialPeriod ?? period,
      vendor: record?.vendor ?? "",
      notes: record?.notes ?? "",
      billingType: normalizeAiBillingType(record?.billingType),
      billingPeriod: normalizeAiBillingPeriod(record?.billingPeriod, normalizeAiBillingType(record?.billingType)),
      recurrenceStartMonth: record?.recurrenceStartMonth || record?.financialPeriod || period,
      recurrenceEndDate: record?.recurrenceEndDate ?? "",
      recurrenceStatus: normalizeRecurrenceStatus(record?.recurrenceStatus, aiCostTypeFromBilling(normalizeAiBillingType(record?.billingType))) || "active",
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
      if (productHead && expenseType === "company") throw new Error("Allocate this AI cost to one or more assigned products.");
      const allocations = rowsToAllocation({
        amountMinor,
        expenseType,
        method: expenseType === "direct" ? "direct" : method,
        rows,
        revenueWeights: weights,
      });
      const billingType = normalizeAiBillingType(values.billingType);
      const provider = values.providerChoice === "Other" ? normalizeAiProvider(values.customProvider) : normalizeAiProvider(values.providerChoice);
      setPending(true);
      await saveAiCost({
        id: editing?.id ?? newId("ai_costs"),
        name: values.platformName,
        platformName: values.platformName,
        provider,
        categoryId: values.categoryId,
        amountMinor,
        currency: values.currency,
        transactionDate: values.transactionDate,
        financialPeriod: values.financialPeriod,
        vendor: values.vendor,
        description: values.notes,
        notes: values.notes,
        billingType,
        billingPeriod: normalizeAiBillingPeriod(values.billingPeriod, billingType),
        expenseType,
        productId: expenseType === "direct" ? allocations[0]?.productId ?? null : null,
        allocations,
        allocationMethod: expenseType === "direct" ? "direct" : method,
        illustrative: editing?.illustrative ?? false,
        createdBy: editing?.createdBy ?? profile.id,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
        status: "posted",
        previousLineIds: editing?.lineIds ?? [],
        costType: aiCostTypeFromBilling(billingType),
        recurrenceStartMonth: billingType === "recurring" ? values.recurrenceStartMonth || values.financialPeriod : "",
        recurrenceEndDate: billingType === "recurring" ? values.recurrenceEndDate : "",
        recurrenceStatus: billingType === "recurring" ? values.recurrenceStatus : undefined,
        recurrenceResumeMonth: editing?.recurrenceResumeMonth ?? "",
        recurringSourceId: editing?.recurringSourceId ?? "",
        applyScope: billingType === "recurring" && editing ? values.applyScope : "future",
      }, profile.id);
      await client.invalidateQueries();
      toast.success(editing ? "AI cost updated" : "AI cost added");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function changeRecurrence(record: AiCostRecord, status: "active" | "paused" | "stopped") {
    if (!profile) return;
    setPending(true);
    try {
      await setAiRecurrenceStatus(record, status, profile.id);
      await client.invalidateQueries();
      toast.success(status === "active" ? "Recurring AI cost resumed" : status === "paused" ? "Recurring AI cost paused" : "Recurring AI cost stopped");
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
      await voidAiCost(confirm);
      await client.invalidateQueries();
      toast.success("AI cost removed from active totals");
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!profile) return null;
  if ((usingParents || productHead ? costs.isLoading || (productHead && lines.isLoading) : lines.isLoading) || categories.isLoading) return <LoadingBlock label="Loading AI costs…" />;
  if (costs.error || lines.error || categories.error) return <ErrorNote message={errorMessage(costs.error ?? lines.error ?? categories.error)} />;
  if (!usingParents && !productHead && (profile.productIds.length === 0) && productId === "all") {
    return <EmptyState title="No assigned products" body="AI costs appear here after products are assigned to this account." />;
  }
  const selectable = (products.data ?? []).filter((product) => !product.archived && (!productHead || profile?.productIds.includes(product.id)));
  const growth = percentChangeBps(currentTotal, previousTotal);
  const providers = [...new Set([...(costs.data ?? []).map((record) => normalizeAiProvider(record.provider)), ...AI_PROVIDERS])].sort((a, b) => a.localeCompare(b));

  return (
    <div className="space-y-4">
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Total AI Costs" value={formatMoney(currentTotal, currency)} hint={periodLabel(period)} tooltip={aiKpiTooltips.total} />
        <Stat label="Current Month AI Costs" value={formatMoney(currentTotal, currency)} hint={`vs ${formatMoney(previousTotal, currency)} in ${periodLabel(previousPeriod(period))}`} tooltip={aiKpiTooltips.current} />
        <Stat label="Previous Month AI Costs" value={formatMoney(previousTotal, currency)} hint={periodLabel(previousPeriod(period))} tooltip={aiKpiTooltips.previous} />
        <Stat label="Month-over-Month Growth" value={growth == null ? "—" : `${growth > 0 ? "+" : ""}${(growth / 100).toFixed(1)}%`} hint={`vs ${periodLabel(previousPeriod(period))}`} tooltip={aiKpiTooltips.growth} />
        <Stat label="Recurring AI Costs" value={formatMoney(recurringTotal, currency)} hint={periodLabel(period)} tooltip={aiKpiTooltips.recurring} />
        <Stat label="One-Time AI Costs" value={formatMoney(oneTimeTotal, currency)} hint={periodLabel(period)} tooltip={aiKpiTooltips.oneTime} />
      </section>

      <section className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
        <Panel title="AI Costs by Category">
          {categorySpend.size === 0 ? <EmptyState title="No category spend" body="Posted AI costs appear here after they are saved." /> : <DonutChart slices={slicesFrom(categorySpend, categoryName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
        <Panel title="AI Costs by Product">
          {productSpend.size === 0 ? <EmptyState title="No product allocation" body="Allocated AI costs appear here for the selected month." /> : <DonutChart slices={slicesFrom(productSpend, productName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search AI costs" className={`${controlClass} max-w-xs`} />
        <select className={`${controlClass} max-w-48`} value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(0); }}>
          <option value="all">All categories</option>
          {(categories.data ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <select className={`${controlClass} max-w-40`} value={providerFilter} onChange={(event) => { setProviderFilter(event.target.value); setPage(0); }}>
          <option value="all">All providers</option>
          {providers.map((provider) => <option key={provider} value={provider}>{provider}</option>)}
        </select>
        <select className={`${controlClass} max-w-40`} value={billingTypeFilter} onChange={(event) => { setBillingTypeFilter(event.target.value); setPage(0); }}>
          <option value="all">All billing types</option>
          {AI_BILLING_TYPES.map((type) => <option key={type} value={type}>{AI_BILLING_TYPE_LABEL[type]}</option>)}
        </select>
        <Button variant="secondary" onClick={() => void exportExcel(`bayiq-ai-costs-${period}.xlsx`, exportRows, "AI Costs")}>Export Excel</Button>
        {writable && (usingParents || productHead) ? <Button onClick={() => start()}>Add AI Cost</Button> : null}
        {writable && !usingParents && !productHead ? <span className="text-sm text-[#667085]">Choose All products to edit shared AI costs.</span> : null}
        {!writable ? <span className="text-sm text-[#667085]">Read only</span> : null}
      </div>
      {visible.length === 0 ? <EmptyState title="No AI costs in this month" body="Posted AI costs for the selected period appear here." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Date", "Provider", "Platform", "Category", "Amount", "Billing", "Product allocation", "Vendor", ""].map((label) => <th key={label} className="px-3 py-3 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={`${record.id}-${"productId" in record ? record.productId : ""}`} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.provider || "—"}</td>
                  <td className="px-3 py-3">{record.platformName || record.name}</td>
                  <td className="px-3 py-3">{categoryName(record.categoryId)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">{AI_BILLING_TYPE_LABEL[normalizeAiBillingType(record.billingType)]}{normalizeAiBillingType(record.billingType) === "recurring" && "recurrenceStatus" in record && record.recurrenceStatus ? ` · ${RECURRENCE_STATUS_LABEL[normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") || "active"]}` : ""}</td>
                  <td className="px-3 py-3">{allocationLabel(record, productName)}</td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                  <td className="px-3 py-3 text-right">
                    {writable && (usingParents || productHead) && "lineIds" in record && (record.lineIds ?? []).length > 0 ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record as AiCostRecord)}>Edit</button>
                        {normalizeAiBillingType(record.billingType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") === "active" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as AiCostRecord, "paused")}>Pause</button> : null}
                        {normalizeAiBillingType(record.billingType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") === "paused" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as AiCostRecord, "active")}>Resume</button> : null}
                        {normalizeAiBillingType(record.billingType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") === "stopped" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as AiCostRecord, "active")}>Reactivate</button> : null}
                        {normalizeAiBillingType(record.billingType) === "recurring" && "recurrenceStatus" in record && normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") !== "stopped" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record as AiCostRecord, "stopped")}>Stop</button> : null}
                        <button type="button" className="text-rose-700" onClick={() => setConfirm(record as AiCostRecord)}>Remove</button>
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
          <DialogHeader title={editing ? "Edit AI cost" : "Add AI Cost"} description="Allocate an AI cost across products. Leave every row blank to keep it unallocated." />
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Date"><input type="date" className={controlClass} {...form.register("transactionDate")} /></Field>
              <Field label="Financial month"><input type="month" className={controlClass} {...form.register("financialPeriod")} /></Field>
              <Field label="AI Provider" error={form.formState.errors.providerChoice?.message}>
                <select className={controlClass} {...form.register("providerChoice")}>
                  {AI_PROVIDERS.map((provider) => <option key={provider} value={provider}>{provider}</option>)}
                </select>
              </Field>
              {watchedProvider === "Other" ? (
                <Field label="Custom provider" error={form.formState.errors.customProvider?.message}><input className={controlClass} {...form.register("customProvider")} /></Field>
              ) : null}
              <Field label="Platform Name" error={form.formState.errors.platformName?.message}><input className={controlClass} {...form.register("platformName")} /></Field>
              <Field label="Cost Category" error={form.formState.errors.categoryId?.message}>
                <select className={controlClass} {...form.register("categoryId")}>{(categories.data ?? []).filter((category) => category.active).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
              </Field>
              <Field label="Amount" error={form.formState.errors.amount?.message}><input className={controlClass} {...form.register("amount")} /></Field>
              <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              <Field label="Billing Type">
                <select className={controlClass} {...form.register("billingType", { onChange: (event) => { const next = normalizeAiBillingType(event.target.value); form.setValue("billingPeriod", normalizeAiBillingPeriod("", next)); } })}>
                  {AI_BILLING_TYPES.map((type) => <option key={type} value={type}>{AI_BILLING_TYPE_LABEL[type]}</option>)}
                </select>
              </Field>
              <Field label="Billing Period">
                <select className={controlClass} {...form.register("billingPeriod")}>
                  {AI_BILLING_PERIODS.map((item) => <option key={item} value={item}>{AI_BILLING_PERIOD_LABEL[item]}</option>)}
                </select>
              </Field>
              {watchedBillingType === "recurring" ? (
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
              {editing && watchedBillingType === "recurring" ? (
                <Field label="Apply changes">
                  <select className={controlClass} {...form.register("applyScope")}>
                    <option value="month">This month only</option>
                    <option value="future">This and future months</option>
                  </select>
                </Field>
              ) : null}
              <Field label="Vendor"><input className={controlClass} {...form.register("vendor")} /></Field>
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
      <ConfirmDialog open={!!confirm} onOpenChange={(next) => { if (!next) setConfirm(null); }} title="Remove this AI cost?" description="The record stays in history and drops out of active totals. Product allocations are removed with it." confirmLabel="Remove" destructive pending={pending} onConfirm={() => void remove()} />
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
    <section className="h-full min-w-0 rounded-2xl border border-[#E6E8EF] bg-white p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}
