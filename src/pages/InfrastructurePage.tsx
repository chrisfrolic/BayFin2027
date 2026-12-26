import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { formatMoney, minorToInput, parseMoneyToMinor, percentChangeBps } from "@shared/money";
import { periodLabel, previousPeriod } from "@shared/periods";
import { infrastructureCategoryKey, infrastructureCategoryLabel } from "@shared/infrastructure-categories";
import { COST_TYPES, CURRENCIES, type AllocationMethod, type InfrastructureCost, type InfrastructureLine } from "@shared/types";
import { CostActionRow, CostFilterRow, uniqueFilterValues } from "@/components/cost-toolbar";
import { CostKpiCard, CostKpiGrid } from "@/components/kpi-card";
import { DonutChart } from "@/components/charts";
import { AllocationPills } from "@/components/allocation-pills";
import { AllocationEditor, emptyRow, Field, rowsToAllocation, type AllocationRow } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { allocationDisplayLabel } from "@/lib/allocation-display";
import { exportExcel, majorUnits } from "@/lib/export";
import { infrastructureKpiTooltips } from "@/lib/kpi-tooltips";
import { COST_TYPE_LABEL } from "@/lib/labels";
import { getSummary, listInfrastructureCategories, listInfrastructure, listInfrastructureLines, listProducts, newId, saveInfrastructure, voidInfrastructure } from "@/services/api";
import { canViewCompanyInfrastructure, canWriteInfrastructure, hasCompanyAccess, infrastructureLineProductIds, isProductHead, ownsAssignedProducts } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";

const schema = z.object({
  name: z.string().trim().min(2, "Enter a name.").max(120),
  infraCategory: z.string().trim().min(1, "Choose a category.").max(80),
  amount: z.string().min(1, "Enter an amount."),
  currency: z.string().length(3),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  financialPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM."),
  vendor: z.string().max(120),
  description: z.string().max(500),
  notes: z.string().max(500),
});

interface InfraRow {
  id: string;
  transactionDate: string;
  name: string;
  infraCategory: string;
  amountMinor: number;
  currency: string;
  vendor: string;
  description: string;
  notes: string;
  allocations: { productId: string; percentBps?: number; amountMinor?: number }[];
  parent: InfrastructureCost | null;
}

export default function InfrastructurePage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const writable = profile ? canWriteInfrastructure(profile) : false;
  const companyBills = profile ? canViewCompanyInfrastructure(profile.role) : false;
  const productHead = profile ? isProductHead(profile.role) : false;
  const companyLineView = profile ? hasCompanyAccess(profile) && !companyBills : false;
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [billingTypeFilter, setBillingTypeFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<InfrastructureCost | null>(null);
  const [confirm, setConfirm] = useState<InfrastructureCost | null>(null);
  const [method, setMethod] = useState<AllocationMethod>("percentage");
  const [rows, setRows] = useState<AllocationRow[]>([emptyRow()]);
  const [pending, setPending] = useState(false);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const visibleProductIds = (products.data ?? []).map((product) => product.id);
  const lineProductIds = profile ? infrastructureLineProductIds(profile, productId, visibleProductIds) : [];
  const records = useQuery({ queryKey: ["infra", currency, period], enabled: !!profile && (companyBills || productHead), queryFn: () => listInfrastructure(currency, period) });
  const previousRecords = useQuery({ queryKey: ["infra", currency, previousPeriod(period)], enabled: !!profile && companyBills, queryFn: () => listInfrastructure(currency, previousPeriod(period)) });
  const lines = useQuery({
    queryKey: ["infra-lines", currency, period, productId, lineProductIds.join("|")],
    enabled: !!profile && !companyBills && (productId !== "all" || lineProductIds.length > 0 || products.isFetched),
    queryFn: () => listInfrastructureLines(currency, period, lineProductIds),
  });
  const previousLines = useQuery({
    queryKey: ["infra-lines", currency, previousPeriod(period), productId, lineProductIds.join("|")],
    enabled: !!profile && !companyBills && (productId !== "all" || lineProductIds.length > 0 || products.isFetched),
    queryFn: () => listInfrastructureLines(currency, previousPeriod(period), lineProductIds),
  });
  const categories = useQuery({ queryKey: ["categories", "infrastructure"], queryFn: listInfrastructureCategories });
  const summary = useQuery({ queryKey: ["summary", currency, period, "weights"], enabled: open && companyBills, queryFn: () => getSummary(currency, period, null) });
  const form = useForm({ resolver: zodResolver(schema) });
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const categoryName = (id: string) => infrastructureCategoryLabel(id, categories.data ?? []);
  const postedParents = (records.data ?? []).filter((record) => record.status === "posted");
  const postedLines = (lines.data ?? []).filter((record) => record.status === "posted");
  const previousParents = (previousRecords.data ?? []).filter((record) => record.status === "posted");
  const previousPostedLines = (previousLines.data ?? []).filter((record) => record.status === "posted");
  const tableRows = useMemo(
    () => buildRows({
      companyBills,
      productHead,
      companyLineView,
      productId,
      parents: postedParents,
      lines: postedLines,
    }),
    [companyBills, productHead, companyLineView, productId, records.data, lines.data],
  );
  const vendors = uniqueFilterValues(tableRows.map((record) => record.vendor));
  const filtered = tableRows.filter((record) => matchesFilters(record, search, categoryFilter, vendorFilter, billingTypeFilter, productName, categoryName));
  const filtersActive = Boolean(search || categoryFilter !== "all" || vendorFilter !== "all" || billingTypeFilter !== "all");
  const analysisRows = scopedInfraRows(companyBills, productId, postedParents, postedLines);
  const totalAmountMinor = analysisRows.reduce((sum, record) => sum + record.amountMinor, 0);
  const previousTotal = scopedInfraRows(companyBills, productId, previousParents, previousPostedLines).reduce((sum, record) => sum + record.amountMinor, 0);
  const recurringTotal = 0;
  const oneTimeTotal = totalAmountMinor;
  const categorySpend = new Map<string, number>();
  const productSpend = new Map<string, number>();
  for (const record of analysisRows) {
    addAmount(categorySpend, infrastructureCategoryKey(record.infraCategory), record.amountMinor);
    if (record.allocations.length > 0) {
      for (const slice of record.allocations) {
        if (productId !== "all" && slice.productId !== productId) continue;
        addAmount(productSpend, slice.productId, slice.amountMinor);
      }
    }
  }
  const exportRows = filtered.map((record) => ({
    Date: record.transactionDate,
    Name: record.name,
    Category: infrastructureCategoryLabel(record.infraCategory, categories.data ?? []),
    Amount: majorUnits(record.amountMinor),
    Product: allocationDisplayLabel(record.allocations, productName),
    Currency: record.currency,
    Vendor: record.vendor,
  }));

  useEffect(() => { setPage(0); }, [productId, period, currency, search, categoryFilter, vendorFilter, billingTypeFilter]);

  function start(record?: InfrastructureCost) {
    setEditing(record ?? null);
    setMethod(record?.allocationMethod ?? "percentage");
    const defaultProduct = productId !== "all" && (!productHead || profile?.productIds.includes(productId))
      ? productId
      : productHead && (profile?.productIds.length ?? 0) === 1
        ? profile?.productIds[0] ?? ""
        : "";
    setRows(record?.allocations.length ? record.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) : [{ productId: defaultProduct, percent: defaultProduct ? "100" : "", amount: "" }]);
    form.reset({
      name: record?.name ?? "",
      infraCategory: record?.infraCategory ?? (categories.data ?? []).find((category) => category.active)?.id ?? "",
      amount: record ? minorToInput(record.amountMinor) : "",
      currency: record?.currency ?? currency,
      transactionDate: record?.transactionDate ?? `${period}-01`,
      financialPeriod: record?.financialPeriod ?? period,
      vendor: record?.vendor ?? "",
      description: record?.description ?? "",
      notes: record?.notes ?? "",
    });
    setOpen(true);
  }

  async function submit(values: z.infer<typeof schema>) {
    if (!profile) return;
    try {
      const amountMinor = parseMoneyToMinor(values.amount);
      if (amountMinor === 0) throw new Error("Amount cannot be zero.");
      const allocations = rowsToAllocation({
        amountMinor,
        expenseType: "shared",
        method,
        rows,
        revenueWeights: (summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) })),
      });
      if (allocations.length === 0) throw new Error("Allocate this cost across products. Percentages must total 100%.");
      if (productHead && !ownsAssignedProducts(profile, allocations.map((slice) => slice.productId))) {
        throw new Error("Product Heads can add infrastructure costs only for assigned products.");
      }
      setPending(true);
      await saveInfrastructure({
        id: editing?.id ?? newId("infrastructure_costs"),
        ...values,
        amountMinor,
        allocationMethod: method,
        allocations,
        illustrative: false,
        createdBy: editing?.createdBy ?? profile.id,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
        status: "posted",
        previousLineIds: editing?.lineIds ?? [],
      }, profile.id);
      await client.invalidateQueries();
      toast.success("Infrastructure cost saved");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!profile) return null;
  if (products.isLoading || categories.isLoading || ((companyBills || productHead) && records.isLoading) || (!companyBills && lines.isLoading) || (companyBills ? previousRecords.isLoading : previousLines.isLoading)) return <LoadingBlock />;
  if (records.error || lines.error || previousRecords.error || previousLines.error || categories.error) return <ErrorNote message={errorMessage(records.error ?? lines.error ?? previousRecords.error ?? previousLines.error ?? categories.error)} />;
  const selectable = (products.data ?? []).filter((product) => !product.archived && (!productHead || profile?.productIds.includes(product.id)));
  const pageRows = filtered.slice(page * 25, page * 25 + 25);
  const growth = percentChangeBps(totalAmountMinor, previousTotal);
  const activeCategories = (categories.data ?? []).filter((category) => category.active);
  const formCategories = editing && !activeCategories.some((category) => category.id === editing.infraCategory)
    ? [...activeCategories, { id: editing.infraCategory, name: categoryName(editing.infraCategory), slug: editing.infraCategory, sortOrder: 0, active: false, createdAt: "" }]
    : activeCategories;

  return (
    <div className="space-y-4">
      <CostKpiGrid>
        <CostKpiCard label="Total Infrastructure Costs" value={formatMoney(totalAmountMinor, currency)} hint={periodLabel(period)} tooltip={infrastructureKpiTooltips.total} />
        <CostKpiCard label="Current Month Infrastructure Costs" value={formatMoney(totalAmountMinor, currency)} hint={`vs ${formatMoney(previousTotal, currency)} in ${periodLabel(previousPeriod(period))}`} tooltip={infrastructureKpiTooltips.current} />
        <CostKpiCard label="Previous Month Infrastructure Costs" value={formatMoney(previousTotal, currency)} hint={periodLabel(previousPeriod(period))} tooltip={infrastructureKpiTooltips.previous} />
        <CostKpiCard label="Infrastructure Cost Growth" value={growth == null ? "—" : `${growth > 0 ? "+" : ""}${(growth / 100).toFixed(1)}%`} hint={`vs ${periodLabel(previousPeriod(period))}`} tooltip={infrastructureKpiTooltips.growth} />
        <CostKpiCard label="Recurring Infrastructure Costs" value={formatMoney(recurringTotal, currency)} hint={periodLabel(period)} tooltip={infrastructureKpiTooltips.recurring} />
        <CostKpiCard label="One-Time Infrastructure Costs" value={formatMoney(oneTimeTotal, currency)} hint={periodLabel(period)} tooltip={infrastructureKpiTooltips.oneTime} />
      </CostKpiGrid>

      <section className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
        <Panel title="Infrastructure Costs by Category">
          {categorySpend.size === 0 ? <EmptyState title="No category spend" body="Posted infrastructure costs appear here after they are saved." /> : <DonutChart slices={slicesFrom(categorySpend, categoryName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
        <Panel title="Infrastructure Costs by Product">
          {productSpend.size === 0 ? <EmptyState title="No product allocation" body="Allocated infrastructure costs appear here for the selected month." /> : <DonutChart slices={slicesFrom(productSpend, productName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
      </section>

      <CostFilterRow
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search Infrastructure Costs"
        category={categoryFilter}
        onCategory={setCategoryFilter}
        categories={(categories.data ?? []).map((category) => ({ id: category.id, name: category.name }))}
        vendor={vendorFilter}
        onVendor={setVendorFilter}
        vendors={vendors}
        billingType={billingTypeFilter}
        onBillingType={setBillingTypeFilter}
        billingTypes={COST_TYPES.map((type) => ({ id: type, label: COST_TYPE_LABEL[type] }))}
        canClear={filtersActive}
        onClear={() => {
          setSearch("");
          setCategoryFilter("all");
          setVendorFilter("all");
          setBillingTypeFilter("all");
        }}
      />
      <CostActionRow>
        <Button variant="secondary" onClick={() => void exportExcel(`bayiq-infrastructure-${period}.xlsx`, exportRows, "Infrastructure Costs")}>Export Excel</Button>
        {writable ? <Button onClick={() => start()}>Add Infrastructure Cost</Button> : <span className="text-sm text-[#667085]">Read only</span>}
      </CostActionRow>
      {filtered.length === 0 ? <EmptyState title={`No infrastructure costs for ${periodLabel(period)}`} body={writable ? "Add AWS, Firebase, hosting, and other platform costs, then allocate them across products." : "Allocated infrastructure shares for the selected product scope will appear here."} /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Date", "Name", "Category", "Amount", "Product", "Vendor", ""].map((label) => <th key={label || "actions"} className={label === "Amount" ? "w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap" : "px-3 py-3 font-medium"}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {pageRows.map((record) => (
                <tr key={record.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3 whitespace-nowrap">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.name}</td>
                  <td className="px-3 py-3">{categoryName(record.infraCategory)}</td>
                  <td className="w-[1%] px-3 py-3 text-right tabular-nums whitespace-nowrap">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">
                    <AllocationPills allocations={record.allocations} productName={productName} />
                  </td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                  <td className="px-3 py-3 text-right">
                    {writable && record.parent && (!productHead || ownsAssignedProducts(profile, record.parent.productIds)) ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record.parent!)}>Edit</button>
                        <button type="button" className="text-rose-700" onClick={() => setConfirm(record.parent)}>Remove</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(filtered.length / 25))} total={filtered.length} onPage={setPage} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editing ? "Edit infrastructure cost" : "Add infrastructure cost"} description="Allocate this cost across products. Percentages must total 100%." />
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Name" error={form.formState.errors.name?.message}><input className={controlClass} {...form.register("name")} /></Field>
              <Field label="Category"><select className={controlClass} {...form.register("infraCategory")}>{formCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
              <Field label="Amount" error={form.formState.errors.amount?.message}><input className={controlClass} {...form.register("amount")} /></Field>
              <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              <Field label="Date"><input type="date" className={controlClass} {...form.register("transactionDate")} /></Field>
              <Field label="Financial month"><input type="month" className={controlClass} {...form.register("financialPeriod")} /></Field>
              <Field label="Vendor"><input className={controlClass} {...form.register("vendor")} /></Field>
              <Field label="Description"><input className={controlClass} {...form.register("description")} /></Field>
              <Field label="Notes"><input className={controlClass} {...form.register("notes")} /></Field>
            </div>
            <AllocationEditor products={selectable} amountMinor={safe(form.watch("amount"))} expenseType="shared" method={method} onMethod={setMethod} rows={rows} onRows={setRows} revenueWeights={(summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) }))} />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={pending} type="submit">{pending ? "Saving…" : "Save"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!confirm} onOpenChange={(next) => { if (!next) setConfirm(null); }} title="Remove this infrastructure cost?" description="It will drop out of active totals and remain in history." confirmLabel="Remove" destructive pending={pending} onConfirm={() => void remove()} />
    </div>
  );

  async function remove() {
    if (!confirm) return;
    setPending(true);
    try {
      await voidInfrastructure(confirm);
      await client.invalidateQueries();
      toast.success("Infrastructure cost removed from active totals");
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
}

function buildRows(input: {
  companyBills: boolean;
  productHead: boolean;
  companyLineView: boolean;
  productId: string;
  parents: InfrastructureCost[];
  lines: InfrastructureLine[];
}): InfraRow[] {
  if (input.companyBills) {
    return input.parents
      .filter((record) => input.productId === "all" || record.productIds.includes(input.productId) || record.allocations.some((slice) => slice.productId === input.productId))
      .map((record) => parentRow(record, input.productId));
  }
  const owned = input.productHead
    ? input.parents.filter((record) => input.productId === "all" || record.productIds.includes(input.productId) || record.allocations.some((slice) => slice.productId === input.productId))
    : [];
  const ownedIds = new Set(owned.map((record) => record.id));
  const shared = groupLines(input.lines.filter((line) => !ownedIds.has(line.infrastructureId)), input.productId, input.companyLineView && input.productId === "all");
  return [...owned.map((record) => parentRow(record, input.productId)), ...shared];
}

function parentRow(record: InfrastructureCost, productId: string): InfraRow {
  return {
    id: record.id,
    transactionDate: record.transactionDate,
    name: record.name,
    infraCategory: record.infraCategory,
    amountMinor: productId === "all" ? record.amountMinor : allocatedAmount(record, productId),
    currency: record.currency,
    vendor: record.vendor,
    description: record.description,
    notes: record.notes,
    allocations: record.allocations.map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
    parent: record,
  };
}

function allocatedAmount(record: InfrastructureCost, productId: string): number {
  return record.allocations.find((slice) => slice.productId === productId)?.amountMinor ?? 0;
}

function scopedInfraRows(companyBills: boolean, productId: string, parents: InfrastructureCost[], lines: InfrastructureLine[]): { infraCategory: string; amountMinor: number; allocations: { productId: string; amountMinor: number }[] }[] {
  if (companyBills && productId === "all") {
    return parents.map((record) => ({
      infraCategory: record.infraCategory,
      amountMinor: record.amountMinor,
      allocations: record.allocations.map((slice) => ({ productId: slice.productId, amountMinor: slice.amountMinor })),
    }));
  }
  if (companyBills) {
    return parents
      .filter((record) => record.productIds.includes(productId) || record.allocations.some((slice) => slice.productId === productId))
      .map((record) => ({
        infraCategory: record.infraCategory,
        amountMinor: allocatedAmount(record, productId),
        allocations: record.allocations.filter((slice) => slice.productId === productId).map((slice) => ({ productId: slice.productId, amountMinor: slice.amountMinor })),
      }))
      .filter((record) => record.amountMinor !== 0);
  }
  return lines.map((record) => ({
    infraCategory: record.infraCategory,
    amountMinor: record.amountMinor,
    allocations: [{ productId: record.productId, amountMinor: record.amountMinor }],
  }));
}

function addAmount(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function slicesFrom(map: Map<string, number>, label: (id: string) => string) {
  return [...map.entries()].filter(([, amount]) => amount !== 0).sort((a, b) => b[1] - a[1]).map(([id, amountMinor]) => ({ id, label: label(id), amountMinor }));
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="h-full min-w-0 rounded-2xl border border-[#E6E8EF] bg-white p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function groupLines(lines: InfrastructureLine[], productId: string, derivePercent: boolean): InfraRow[] {
  const groups = new Map<string, InfrastructureLine[]>();
  for (const line of lines) {
    const current = groups.get(line.infrastructureId) ?? [];
    current.push(line);
    groups.set(line.infrastructureId, current);
  }
  return [...groups.entries()].map(([id, group]) => {
    const first = group[0]!;
    const visible = productId === "all" ? group : group.filter((line) => line.productId === productId);
    const amountMinor = visible.reduce((sum, line) => sum + line.amountMinor, 0);
    const basis = derivePercent ? group.reduce((sum, line) => sum + line.amountMinor, 0) : 0;
    return {
      id,
      transactionDate: first.transactionDate,
      name: first.name,
      infraCategory: first.infraCategory,
      amountMinor,
      currency: first.currency,
      vendor: first.vendor,
      description: first.description,
      notes: "",
      allocations: visible.map((line) => ({
        productId: line.productId,
        percentBps: derivePercent && basis !== 0 ? Math.round((line.amountMinor * 10_000) / basis) : undefined,
        amountMinor: line.amountMinor,
      })),
      parent: null,
    };
  });
}

function matchesFilters(
  record: InfraRow,
  search: string,
  categoryFilter: string,
  vendorFilter: string,
  billingTypeFilter: string,
  productName: (id: string) => string,
  categoryName: (id: string) => string,
): boolean {
  if (categoryFilter !== "all" && infrastructureCategoryKey(record.infraCategory) !== infrastructureCategoryKey(categoryFilter) && record.infraCategory !== categoryFilter) return false;
  if (vendorFilter !== "all" && record.vendor !== vendorFilter) return false;
  if (billingTypeFilter !== "all" && billingTypeFilter !== "one_time") return false;
  const needle = search.toLowerCase();
  if (!needle) return true;
  return `${record.name} ${record.vendor} ${categoryName(record.infraCategory)} ${record.description} ${record.notes} ${record.allocations.map((item) => productName(item.productId)).join(" ")}`.toLowerCase().includes(needle);
}

function safe(value: string): number | null {
  try { return parseMoneyToMinor(value); } catch { return null; }
}
