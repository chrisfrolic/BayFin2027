import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Server } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { formatMoney, minorToInput, parseMoneyToMinor } from "@shared/money";
import { openPeriodsEnding, periodLabel } from "@shared/periods";
import { CURRENCIES, INFRA_CATEGORIES, type AllocationMethod, type FinancialSummary, type InfrastructureCost } from "@shared/types";
import { TrendChart } from "@/components/charts";
import { KpiCard } from "@/components/kpi-card";
import { AllocationEditor, emptyRow, Field, rowsToAllocation, type AllocationRow } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { exportCsv, majorUnits } from "@/lib/export";
import { INFRA_LABEL } from "@/lib/labels";
import { combineAssigned } from "@/lib/combine";
import { canViewCompanyInfrastructure, canWriteFinancials, infrastructureLineProductIds, isProductHead } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { getSummary, listInfrastructure, listInfrastructureLines, listProducts, newId, saveInfrastructure, voidInfrastructure } from "@/services/api";

const schema = z.object({
  name: z.string().trim().min(2, "Enter a name.").max(120),
  infraCategory: z.enum(INFRA_CATEGORIES),
  amount: z.string().min(1, "Enter an amount."),
  currency: z.string().length(3),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  financialPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM."),
  vendor: z.string().max(120),
  description: z.string().max(500),
  notes: z.string().max(500),
});

export default function InfrastructurePage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const writable = profile ? canWriteFinancials(profile.role) : false;
  const companyBills = profile ? canViewCompanyInfrastructure(profile.role) : false;
  const productHead = profile ? isProductHead(profile.role) : false;
  const usingParents = companyBills && productId === "all";
  const [search, setSearch] = useState("");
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
  const records = useQuery({ queryKey: ["infra", currency, period], enabled: !!profile && usingParents, queryFn: () => listInfrastructure(currency, period) });
  const lines = useQuery({
    queryKey: ["infra-lines", currency, period, productId, lineProductIds.join("|")],
    enabled: !!profile && !usingParents && (productId !== "all" || lineProductIds.length > 0 || products.isFetched),
    queryFn: () => listInfrastructureLines(currency, period, lineProductIds),
  });
  const periods = openPeriodsEnding(period, 6);
  const trend = useQuery({
    queryKey: ["summaries", "infra", currency, productId, lineProductIds.join("|"), periods.join("|")],
    enabled: !!profile && (usingParents || productId !== "all" || lineProductIds.length > 0 || products.isFetched),
    queryFn: () => Promise.all(periods.map((item) => loadInfraSummary(currency, item, usingParents, productId, lineProductIds))),
  });
  const summary = useQuery({ queryKey: ["summary", currency, period, "weights"], enabled: open && companyBills, queryFn: () => getSummary(currency, period, null) });
  const form = useForm({ resolver: zodResolver(schema) });
  const source = usingParents ? records.data ?? [] : [];
  const filtered = source.filter((record) => record.status === "posted" && record.name.toLowerCase().includes(search.toLowerCase()));
  const lineRows = (lines.data ?? []).filter((record) => record.status === "posted" && record.name.toLowerCase().includes(search.toLowerCase()));
  const total = usingParents ? filtered.length : lineRows.length;
  const totalAmountMinor = usingParents
    ? (records.data ?? []).filter((record) => record.status === "posted").reduce((sum, record) => sum + record.amountMinor, 0)
    : (lines.data ?? []).filter((record) => record.status === "posted").reduce((sum, record) => sum + record.amountMinor, 0);
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const exportRows = usingParents
    ? filtered.map((record) => ({
      Date: record.transactionDate,
      Name: record.name,
      Category: INFRA_LABEL[record.infraCategory],
      Amount: majorUnits(record.amountMinor),
      Currency: record.currency,
      Vendor: record.vendor,
    }))
    : lineRows.map((record) => ({
      Date: record.transactionDate,
      Name: record.name,
      Product: productName(record.productId),
      Category: INFRA_LABEL[record.infraCategory],
      Amount: majorUnits(record.amountMinor),
      Currency: record.currency,
      Vendor: record.vendor,
    }));

  function start(record?: InfrastructureCost) {
    setEditing(record ?? null);
    setMethod(record?.allocationMethod ?? "percentage");
    setRows(record?.allocations.length ? record.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) : [emptyRow()]);
    form.reset({
      name: record?.name ?? "",
      infraCategory: record?.infraCategory ?? "aws",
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
        expenseType: rows.some((row) => row.productId) ? "shared" : "company",
        method,
        rows,
        revenueWeights: (summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) })),
      });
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
  if (records.isLoading || lines.isLoading || products.isLoading) return <LoadingBlock />;
  if (records.error || lines.error) return <ErrorNote message={errorMessage(records.error ?? lines.error)} />;
  const points = periods.map((item, index) => ({
    period: item,
    revenueMinor: trend.data?.[index]?.revenueMinor ?? 0,
    expenseMinor: trend.data?.[index]?.infrastructureCostMinor ?? 0,
    netMinor: (trend.data?.[index]?.revenueMinor ?? 0) - (trend.data?.[index]?.infrastructureCostMinor ?? 0),
  }));

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
        <h2 className="mb-3 font-semibold">Infrastructure trend</h2>
        <p className="mb-2 text-sm text-[#667085]">The bars show infrastructure cost. Revenue is included for context. AWS Cost Explorer can feed this module later; this version is entered manually.</p>
        <TrendChart points={points} currency={currency} />
      </section>
      <div className="flex flex-wrap gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search infrastructure" className={`${controlClass} max-w-xs`} />
        <Button variant="secondary" onClick={() => exportCsv(`bayiq-infrastructure-${period}.csv`, exportRows)}>Export CSV</Button>
        {writable && usingParents ? <Button onClick={() => start()}>Add infrastructure cost</Button> : null}
      </div>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard label="Total Amount" value={formatMoney(totalAmountMinor, currency)} icon={<Server className="size-4" />} tone="teal" />
      </section>
      {total === 0 ? <EmptyState title={`No infrastructure costs for ${periodLabel(period)}`} body={writable ? "Add AWS, Firebase, hosting, and other platform costs, then allocate them across products." : "Allocated infrastructure shares for the selected product scope will appear here."} /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{(usingParents ? ["Date", "Name", "Category", "Amount", "Vendor", ""] : ["Date", "Name", "Product", "Category", "Amount", "Vendor"]).map((label) => <th key={label} className={label === "Amount" ? "w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap" : "px-3 py-3 font-medium"}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {usingParents ? filtered.slice(page * 25, page * 25 + 25).map((record) => (
                <tr key={record.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.name}</td>
                  <td className="px-3 py-3">{INFRA_LABEL[record.infraCategory]}</td>
                  <td className="w-[1%] px-3 py-3 text-right tabular-nums whitespace-nowrap">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                  <td className="px-3 py-3 text-right">
                    {writable ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record)}>Edit</button>
                        <button type="button" className="text-rose-700" onClick={() => setConfirm(record)}>Remove</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              )) : lineRows.slice(page * 25, page * 25 + 25).map((record) => (
                <tr key={record.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.name}</td>
                  <td className="px-3 py-3">{productName(record.productId)}</td>
                  <td className="px-3 py-3">{INFRA_LABEL[record.infraCategory]}</td>
                  <td className="w-[1%] px-3 py-3 text-right tabular-nums whitespace-nowrap">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / 25))} total={total} onPage={setPage} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editing ? "Edit infrastructure cost" : "Add infrastructure cost"} description="Allocate a shared platform bill across products. Leave every row blank to keep it unallocated." />
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Name" error={form.formState.errors.name?.message}><input className={controlClass} {...form.register("name")} /></Field>
              <Field label="Category"><select className={controlClass} {...form.register("infraCategory")}>{INFRA_CATEGORIES.map((item) => <option key={item} value={item}>{INFRA_LABEL[item]}</option>)}</select></Field>
              <Field label="Amount" error={form.formState.errors.amount?.message}><input className={controlClass} {...form.register("amount")} /></Field>
              <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              <Field label="Date"><input type="date" className={controlClass} {...form.register("transactionDate")} /></Field>
              <Field label="Financial month"><input type="month" className={controlClass} {...form.register("financialPeriod")} /></Field>
              <Field label="Vendor"><input className={controlClass} {...form.register("vendor")} /></Field>
              <Field label="Description"><input className={controlClass} {...form.register("description")} /></Field>
              <Field label="Notes"><input className={controlClass} {...form.register("notes")} /></Field>
            </div>
            <AllocationEditor products={(products.data ?? []).filter((product) => !product.archived && (!productHead || profile?.productIds.includes(product.id)))} amountMinor={safe(form.watch("amount"))} expenseType={rows.some((row) => row.productId) ? "shared" : "company"} method={method} onMethod={setMethod} rows={rows} onRows={setRows} revenueWeights={(summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) }))} />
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

function safe(value: string): number | null {
  try { return parseMoneyToMinor(value); } catch { return null; }
}

async function loadInfraSummary(currency: string, period: string, companyBills: boolean, productId: string, productIds: string[]): Promise<FinancialSummary | null> {
  if (companyBills) return getSummary(currency, period, null);
  if (productId !== "all") return getSummary(currency, period, productId);
  const parts = (await Promise.all(productIds.map((id) => getSummary(currency, period, id)))).filter((item): item is FinancialSummary => item != null);
  return parts.length ? combineAssigned(parts, currency, period) : null;
}
