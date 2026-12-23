import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { parseMoneyToMinor, minorToInput, formatMoney } from "@shared/money";
import { parseRevenueImportRows, REVENUE_TEMPLATE_ROWS, revenueImportKey } from "@shared/finance-import";
import { CURRENCIES, type RevenueRecord } from "@shared/types";
import { FinanceImportCard } from "@/components/finance-import";
import { Field } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters, useHeaderAction } from "@/context/FilterContext";
import { exportCsv, exportExcel, majorUnits } from "@/lib/export";
import { canWriteAssignedFinancials, hasCompanyAccess, isProductHead } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { importRevenueRecords, importWrittenCount, listCategories, listProducts, listRevenue, newId, saveRevenue, voidRevenue } from "@/services/api";
import { toast } from "sonner";

const schema = z.object({
  productId: z.string().min(1, "Choose a product."),
  categoryId: z.string().min(1, "Choose a category."),
  amount: z.string().min(1, "Enter an amount."),
  currency: z.string().length(3),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  financialPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM."),
  description: z.string().max(500),
  referenceNumber: z.string().max(60),
});
type FormValues = z.infer<typeof schema>;

export default function RevenuePage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [showVoid, setShowVoid] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RevenueRecord | null>(null);
  const [confirm, setConfirm] = useState<RevenueRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importSummary, setImportSummary] = useState("");
  const company = profile ? hasCompanyAccess(profile) : false;
  const scope = useMemo(() => {
    if (!profile) return { company: false, productIds: [] as string[] };
    if (company && productId === "all") return { company: true, productIds: [] as string[] };
    return { company: false, productIds: productId === "all" ? profile.productIds : [productId] };
  }, [profile, company, productId]);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "revenue"], queryFn: () => listCategories("revenue_categories") });
  const revenue = useQuery({ queryKey: ["revenue", currency, period, scope.company, scope.productIds.join("|")], enabled: !!profile, queryFn: () => listRevenue(currency, period, scope) });
  const writable = profile ? canWriteAssignedFinancials(profile) : false;
  const form = useForm<FormValues>({ resolver: zodResolver(schema) });
  const name = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const categoryName = (id: string) => categories.data?.find((category) => category.id === id)?.name ?? id;
  const rows = (revenue.data ?? [])
    .filter((record) => (showVoid || record.status === "posted") && `${record.description} ${record.referenceNumber} ${name(record.productId)}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
  const pageCount = Math.max(1, Math.ceil(rows.length / 25));
  const visible = rows.slice(page * 25, page * 25 + 25);
  const exportRows = rows.filter((record) => record.status === "posted").map((record) => ({
    Date: record.transactionDate,
    Product: name(record.productId),
    Category: categoryName(record.categoryId),
    Amount: majorUnits(record.amountMinor),
    Currency: record.currency,
    Description: record.description,
    Reference: record.referenceNumber,
  }));
  useHeaderAction(useMemo(() => ({ label: "Export CSV", onClick: () => exportCsv(`bayiq-revenue-${period}.csv`, exportRows) }), [exportRows, period]));

  function start(record?: RevenueRecord) {
    setEditing(record ?? null);
    form.reset(record ? {
      productId: record.productId,
      categoryId: record.categoryId,
      amount: minorToInput(record.amountMinor),
      currency: record.currency,
      transactionDate: record.transactionDate,
      financialPeriod: record.financialPeriod,
      description: record.description,
      referenceNumber: record.referenceNumber,
    } : {
      productId: productId === "all" ? "" : productId,
      categoryId: categories.data?.[0]?.id ?? "",
      amount: "",
      currency,
      transactionDate: `${period}-01`,
      financialPeriod: period,
      description: "",
      referenceNumber: "",
    });
    setOpen(true);
  }

  async function submit(values: FormValues) {
    if (!profile) return;
    let amountMinor = 0;
    try {
      amountMinor = parseMoneyToMinor(values.amount);
      if (amountMinor === 0) throw new Error("Amount cannot be zero. Use a negative amount for a refund.");
    } catch (error) {
      toast.error(errorMessage(error));
      return;
    }
    setPending(true);
    try {
      await saveRevenue({
        id: editing?.id ?? newId("revenue"),
        ...values,
        amountMinor,
        illustrative: editing?.illustrative ?? false,
        createdBy: editing?.createdBy ?? profile.id,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
        status: editing?.status ?? "posted",
      }, profile.id);
      await client.invalidateQueries();
      toast.success(editing ? "Revenue updated" : "Revenue added");
      setOpen(false);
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
      await voidRevenue(confirm);
      await client.invalidateQueries();
      toast.success("Revenue removed from active totals");
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const parsedImport = parseRevenueImportRows(importRows, products.data ?? [], categories.data ?? [], { period, currency, productId, allowedProductIds: profile && isProductHead(profile.role) ? profile.productIds : undefined });

  async function commitRevenueImport() {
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
      const importScope = company
        ? { company: true, productIds: [] as string[] }
        : { company: false, productIds: profile.productIds };
      const existing = (await Promise.all(currencies.map((item) => listRevenue(item, period, importScope)))).flat();
      const fresh: Omit<RevenueRecord, "updatedAt">[] = [];
      const seen = new Set(existing.map((record) => revenueImportKey(record)));
      for (const row of parsedImport.records) {
        const key = revenueImportKey(row);
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        fresh.push({
          id: newId("revenue"),
          productId: row.productId,
          categoryId: row.categoryId,
          amountMinor: row.amountMinor,
          currency: row.currency,
          transactionDate: row.transactionDate,
          financialPeriod: row.financialPeriod,
          description: row.description,
          referenceNumber: row.referenceNumber,
          illustrative: false,
          createdBy: profile.id,
          createdAt: new Date().toISOString(),
          status: row.status,
        });
      }
      if (fresh.length > 0) imported = await importRevenueRecords(fresh, profile.id);
      await client.invalidateQueries();
      setImportSummary(`Imported ${imported}, skipped ${skipped}, failed 0.`);
      toast.success(`Imported ${imported} revenue records`);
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
  if (revenue.isLoading) return <LoadingBlock />;
  if (revenue.error) return <ErrorNote message={errorMessage(revenue.error)} />;
  const choices = (products.data ?? []).filter((product) => !product.archived && product.status !== "discontinued" && (!profile || !isProductHead(profile.role) || profile.productIds.includes(product.id)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search revenue" className={`${controlClass} max-w-xs`} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showVoid} onChange={(event) => setShowVoid(event.target.checked)} /> Show removed</label>
        <Button variant="secondary" onClick={() => void exportExcel(`bayiq-revenue-${period}.xlsx`, exportRows, "Revenue")}>Export Excel</Button>
        {writable ? <Button onClick={() => start()}>Add revenue</Button> : <span className="text-sm text-[#667085]">Read only</span>}
      </div>
      {writable ? (
        <FinanceImportCard
          title="Import revenue"
          instructions="Columns: Date or Month, Product, Revenue Category, Revenue Source, Description, Amount, Currency, Status. Optional fields may be blank. Rows must match the selected month and product filter."
          templateName="bayiq-revenue-import-template.xlsx"
          templateRows={REVENUE_TEMPLATE_ROWS}
          previewColumns={["Date", "Product", "Category", "Amount", "Currency", "Source"]}
          previewRows={parsedImport.records.map((row) => [row.transactionDate, name(row.productId), categoryName(row.categoryId), majorUnits(row.amountMinor), row.currency, row.referenceNumber])}
          errors={parsedImport.errors}
          pending={pending}
          onRows={(rows) => { setImportRows(rows); setImportSummary(""); }}
          onImport={() => void commitRevenueImport()}
        />
      ) : null}
      {importSummary ? <p className="text-sm text-[#667085]">{importSummary}</p> : null}
      {visible.length === 0 ? <EmptyState title="No revenue in this month" body="Revenue posted for the selected period and currency appears here." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Date", "Product", "Category", "Amount", "Currency", "Description", "Reference", ""].map((label) => <th key={label} className={label === "Amount" ? "w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap" : "px-3 py-3 font-medium"}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={record.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{name(record.productId)}</td>
                  <td className="px-3 py-3">{categoryName(record.categoryId)}</td>
                  <td className="w-[1%] px-3 py-3 text-right tabular-nums whitespace-nowrap">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">{record.currency}</td>
                  <td className="px-3 py-3">{record.description || "—"}{record.status === "void" ? " · Removed" : ""}</td>
                  <td className="px-3 py-3">{record.referenceNumber || "—"}</td>
                  <td className="px-3 py-3 text-right">
                    {writable && record.status === "posted" ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record)}>Edit</button>
                        <button type="button" className="text-rose-700" onClick={() => setConfirm(record)}>Remove</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={Math.min(page, pageCount - 1)} pageCount={pageCount} total={rows.length} onPage={setPage} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editing ? "Edit revenue" : "Add revenue"} description="Use a negative amount for a refund or credit. Different currencies are not combined." />
          <form className="grid gap-4 md:grid-cols-2" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <Field label="Product" error={form.formState.errors.productId?.message}>
              <select className={controlClass} {...form.register("productId")}>{choices.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>
            </Field>
            <Field label="Revenue category" error={form.formState.errors.categoryId?.message}>
              <select className={controlClass} {...form.register("categoryId")}>{(categories.data ?? []).filter((category) => category.active).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
            </Field>
            <Field label="Amount" error={form.formState.errors.amount?.message} hint="Negative amounts are refunds."><input className={controlClass} inputMode="decimal" {...form.register("amount")} /></Field>
            <Field label="Currency" error={form.formState.errors.currency?.message}>
              <select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select>
            </Field>
            <Field label="Revenue date" error={form.formState.errors.transactionDate?.message}><input type="date" className={controlClass} {...form.register("transactionDate")} /></Field>
            <Field label="Financial month" error={form.formState.errors.financialPeriod?.message}><input type="month" className={controlClass} {...form.register("financialPeriod")} /></Field>
            <Field label="Description" error={form.formState.errors.description?.message}><input className={controlClass} {...form.register("description")} /></Field>
            <Field label="Reference number" error={form.formState.errors.referenceNumber?.message}><input className={controlClass} {...form.register("referenceNumber")} /></Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={pending} type="submit">{pending ? "Saving…" : "Save revenue"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!confirm} onOpenChange={(next) => { if (!next) setConfirm(null); }} title="Remove this revenue record?" description="It will leave active totals and stay in the history as a removed record. This changes the dashboard." confirmLabel="Remove" destructive pending={pending} onConfirm={() => void remove()} />
    </div>
  );
}
