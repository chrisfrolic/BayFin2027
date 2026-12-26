import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { formatMoney, minorToInput, parseMoneyToMinor, percentChangeBps } from "@shared/money";
import { EXPENSE_TEMPLATE_ROWS, expenseImportKey, parseExpenseImportRows } from "@shared/finance-import";
import { normalizeCostType, normalizeRecurrenceStatus } from "@shared/recurring-expenses";
import { periodLabel, previousPeriod } from "@shared/periods";
import { ALLOCATION_METHODS, COST_TYPES, CURRENCIES, EXPENSE_TYPES, RECURRENCE_STATUSES, type AllocationMethod, type CostType, type ExpenseLine, type ExpenseRecord, type ExpenseType, type RecurrenceStatus } from "@shared/types";
import { FinanceImportCard } from "@/components/finance-import";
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
import { expenseKpiTooltips } from "@/lib/kpi-tooltips";
import { ALLOCATION_LABEL, COST_TYPE_LABEL, EXPENSE_TYPE_LABEL, RECURRENCE_STATUS_LABEL } from "@/lib/labels";
import { canWriteAssignedFinancials, hasCompanyAccess, isProductHead, ownsAssignedProducts } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { getSummary, importExpenseRecords, importWrittenCount, listCategories, listExpenseLines, listExpenses, listProducts, newId, saveExpense, setRecurrenceStatus, voidExpense } from "@/services/api";
import { toast } from "sonner";

const schema = z.object({
  name: z.string().trim().min(2, "Enter an expense name.").max(120),
  categoryId: z.string().min(1, "Choose a category."),
  amount: z.string().min(1, "Enter an amount."),
  currency: z.string().length(3),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  financialPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM."),
  vendor: z.string().max(120),
  description: z.string().max(500),
  expenseType: z.enum(EXPENSE_TYPES),
  notes: z.string().max(500),
  costType: z.enum(COST_TYPES),
  recurrenceStartMonth: z.string(),
  recurrenceEndDate: z.string(),
  recurrenceStatus: z.enum(RECURRENCE_STATUSES),
});

interface ExpenseRow {
  id: string;
  transactionDate: string;
  name: string;
  categoryId: string;
  amountMinor: number;
  currency: string;
  vendor: string;
  description: string;
  notes: string;
  costType?: CostType;
  recurrenceStatus?: RecurrenceStatus | "";
  allocations: { productId: string; percentBps?: number; amountMinor?: number }[];
  parent: ExpenseRecord | null;
}

export default function ExpensesPage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const company = profile ? hasCompanyAccess(profile) : false;
  const writable = profile ? canWriteAssignedFinancials(profile) : false;
  const productHead = profile ? isProductHead(profile.role) : false;
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [billingTypeFilter, setBillingTypeFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [confirm, setConfirm] = useState<ExpenseRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importSummary, setImportSummary] = useState("");
  const [method, setMethod] = useState<AllocationMethod>("percentage");
  const [rows, setRows] = useState<AllocationRow[]>([emptyRow()]);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const expenses = useQuery({ queryKey: ["expenses", currency, period], enabled: !!profile && (company || productHead), queryFn: () => listExpenses(currency, period) });
  const previousExpenses = useQuery({ queryKey: ["expenses", currency, previousPeriod(period)], enabled: !!profile && company, queryFn: () => listExpenses(currency, previousPeriod(period)) });
  const lines = useQuery({
    queryKey: ["expense-lines", currency, period, productId, profile?.productIds.join("|")],
    enabled: !!profile && !company,
    queryFn: () => listExpenseLines(currency, period, productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const previousLines = useQuery({
    queryKey: ["expense-lines", currency, previousPeriod(period), productId, profile?.productIds.join("|")],
    enabled: !!profile && !company,
    queryFn: () => listExpenseLines(currency, previousPeriod(period), productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { expenseType: "direct" as ExpenseType, costType: "one_time" as CostType, currency, financialPeriod: period, name: "", categoryId: "", amount: "", transactionDate: "", vendor: "", description: "", notes: "", recurrenceStartMonth: period, recurrenceEndDate: "", recurrenceStatus: "active" as RecurrenceStatus } });
  const watchedCostType = form.watch("costType");
  const watchedPeriod = form.watch("financialPeriod") || period;
  const watchedType = form.watch("expenseType");
  const watchedCategory = form.watch("categoryId");
  const summary = useQuery({ queryKey: ["summary", currency, watchedPeriod, "weights"], enabled: open && company, queryFn: () => getSummary(currency, watchedPeriod, null) });
  const weights = (summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) }));
  const categoryName = (id: string) => categories.data?.find((category) => category.id === id)?.name ?? id;
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const postedParents = (expenses.data ?? []).filter((record) => record.status === "posted");
  const postedLines = (lines.data ?? []).filter((record) => record.status === "posted");
  const previousParents = (previousExpenses.data ?? []).filter((record) => record.status === "posted");
  const previousPostedLines = (previousLines.data ?? []).filter((record) => record.status === "posted");
  const tableRows = useMemo(
    () => buildRows({ company, productHead, productId, parents: postedParents, lines: postedLines }),
    [company, productHead, productId, expenses.data, lines.data],
  );
  const vendors = uniqueFilterValues(tableRows.map((record) => record.vendor));
  const filtered = tableRows.filter((record) => matchesFilters(record, search, categoryFilter, vendorFilter, billingTypeFilter, categoryName, productName));
  const filtersActive = Boolean(search || categoryFilter !== "all" || vendorFilter !== "all" || billingTypeFilter !== "all");
  const pageCount = Math.max(1, Math.ceil(filtered.length / 25));
  const visible = filtered.slice(page * 25, page * 25 + 25);
  const analysisRows = scopedExpenseRows(company, productId, postedParents, postedLines);
  const totalAmountMinor = analysisRows.reduce((sum, record) => sum + record.amountMinor, 0);
  const previousTotal = scopedExpenseRows(company, productId, previousParents, previousPostedLines).reduce((sum, record) => sum + record.amountMinor, 0);
  const recurringTotal = analysisRows.filter((record) => normalizeCostType(record.costType) === "recurring").reduce((sum, record) => sum + record.amountMinor, 0);
  const oneTimeTotal = totalAmountMinor - recurringTotal;
  const categorySpend = new Map<string, number>();
  const productSpend = new Map<string, number>();
  for (const record of analysisRows) {
    addAmount(categorySpend, record.categoryId, record.amountMinor);
    if (record.allocations.length > 0) {
      for (const slice of record.allocations) {
        if (productId !== "all" && slice.productId !== productId) continue;
        addAmount(productSpend, slice.productId, slice.amountMinor);
      }
    } else if (record.productId) {
      addAmount(productSpend, record.productId, record.amountMinor);
    }
  }
  const exportRows = filtered.map((record) => ({
    Date: record.transactionDate,
    Name: record.name,
    Category: categoryName(record.categoryId),
    Amount: majorUnits(record.amountMinor),
    Currency: record.currency,
    Product: allocationDisplayLabel(record.allocations, productName),
    Vendor: record.vendor,
    "Cost Type": COST_TYPE_LABEL[normalizeCostType(record.costType)],
    Description: record.description,
  }));

  useEffect(() => { setPage(0); }, [productId, period, currency, search, categoryFilter, vendorFilter, billingTypeFilter]);

  function start(record?: ExpenseRecord) {
    setEditing(record ?? null);
    setMethod(record?.allocationMethod ?? (record?.expenseType === "direct" ? "direct" : "percentage"));
    const defaultProduct = productId !== "all" && (!productHead || profile?.productIds.includes(productId))
      ? productId
      : productHead && (profile?.productIds.length ?? 0) === 1
        ? profile?.productIds[0] ?? ""
        : "";
    setRows(record && record.allocations.length > 0 ? record.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) : [{ productId: defaultProduct, percent: defaultProduct ? "100" : "", amount: "" }]);
    form.reset({
      name: record?.name ?? "",
      categoryId: record?.categoryId ?? categories.data?.[0]?.id ?? "",
      amount: record ? minorToInput(record.amountMinor) : "",
      currency: record?.currency ?? currency,
      transactionDate: record?.transactionDate ?? `${period}-01`,
      financialPeriod: record?.financialPeriod ?? period,
      vendor: record?.vendor ?? "",
      description: record?.description ?? "",
      expenseType: record?.expenseType ?? "direct",
      notes: record?.notes ?? "",
      costType: normalizeCostType(record?.costType),
      recurrenceStartMonth: record?.recurrenceStartMonth || record?.financialPeriod || period,
      recurrenceEndDate: record?.recurrenceEndDate ?? "",
      recurrenceStatus: normalizeRecurrenceStatus(record?.recurrenceStatus, normalizeCostType(record?.costType)) || "active",
    });
    setOpen(true);
  }

  async function submit(values: z.infer<typeof schema>) {
    if (!profile) return;
    let amountMinor = 0;
    try {
      amountMinor = parseMoneyToMinor(values.amount);
      if (amountMinor === 0) throw new Error("Amount cannot be zero.");
      const allocations = rowsToAllocation({ amountMinor, expenseType: values.expenseType, method: values.expenseType === "direct" ? "direct" : method, rows, revenueWeights: weights });
      if (values.expenseType !== "company" && allocations.length === 0) throw new Error("Allocate this expense across products. Percentages must total 100%.");
      if (values.expenseType === "shared" && allocations.reduce((sum, slice) => sum + slice.percentBps, 0) !== 10_000) {
        throw new Error("Allocations must equal 100%.");
      }
      if (productHead && !ownsAssignedProducts(profile, allocations.map((slice) => slice.productId))) {
        throw new Error("Product Heads can add expenses only for assigned products.");
      }
      setPending(true);
      await saveExpense({
        id: editing?.id ?? newId("expenses"),
        ...values,
        amountMinor,
        productId: values.expenseType === "direct" ? allocations[0]?.productId ?? null : null,
        allocations,
        allocationMethod: values.expenseType === "direct" ? "direct" : method,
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
      }, profile.id);
      await client.invalidateQueries();
      toast.success(editing ? "Expense updated" : "Expense added");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function changeRecurrence(record: ExpenseRecord, status: "active" | "paused" | "stopped") {
    if (!profile) return;
    setPending(true);
    try {
      await setRecurrenceStatus(record, status, profile.id);
      await client.invalidateQueries();
      toast.success(status === "active" ? "Recurring expense resumed" : status === "paused" ? "Recurring expense paused" : "Recurring expense stopped");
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
      await voidExpense(confirm);
      await client.invalidateQueries();
      toast.success("Expense removed from active totals");
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const parsedImport = parseExpenseImportRows(importRows, products.data ?? [], categories.data ?? [], { period, currency, productId, allowedProductIds: productHead ? profile?.productIds : undefined });

  async function commitExpenseImport() {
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
      const current = (await Promise.all(currencies.map((item) => listExpenses(item, period)))).flat();
      const seen = new Set(current.map((record) => expenseImportKey(record)));
      const fresh: Omit<ExpenseRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds">[] = [];
      for (const row of parsedImport.records) {
        const key = expenseImportKey({ ...row, productIds: row.allocations.map((slice) => slice.productId) });
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        fresh.push({
          id: newId("expenses"),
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
        });
      }
      if (fresh.length > 0) imported = await importExpenseRecords(fresh, profile.id);
      await client.invalidateQueries();
      setImportSummary(`Imported ${imported}, skipped ${skipped}, failed 0.`);
      toast.success(`Imported ${imported} expenses`);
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
  if ((company || productHead ? expenses.isLoading || (productHead && lines.isLoading) : lines.isLoading) || (company ? previousExpenses.isLoading : previousLines.isLoading) || categories.isLoading) return <LoadingBlock label="Loading expenses…" />;
  if (expenses.error || lines.error || previousExpenses.error || previousLines.error || categories.error) return <ErrorNote message={errorMessage(expenses.error ?? lines.error ?? previousExpenses.error ?? previousLines.error ?? categories.error)} />;
  if (!company && !productHead && (profile.productIds.length === 0) && productId === "all") {
    return <EmptyState title="No assigned products" body="Expenses appear here after products are assigned to this account." />;
  }
  const selectable = (products.data ?? []).filter((product) => !product.archived && (!productHead || profile?.productIds.includes(product.id)));
  const payrollWarning = /employee/i.test(categoryName(watchedCategory));
  const growth = percentChangeBps(totalAmountMinor, previousTotal);

  return (
    <div className="space-y-4">
      <CostKpiGrid>
        <CostKpiCard label="Total Expenses" value={formatMoney(totalAmountMinor, currency)} hint={periodLabel(period)} tooltip={expenseKpiTooltips.total} />
        <CostKpiCard label="Current Month Expenses" value={formatMoney(totalAmountMinor, currency)} hint={`vs ${formatMoney(previousTotal, currency)} in ${periodLabel(previousPeriod(period))}`} tooltip={expenseKpiTooltips.current} />
        <CostKpiCard label="Previous Month Expenses" value={formatMoney(previousTotal, currency)} hint={periodLabel(previousPeriod(period))} tooltip={expenseKpiTooltips.previous} />
        <CostKpiCard label="Expense Growth" value={growth == null ? "—" : `${growth > 0 ? "+" : ""}${(growth / 100).toFixed(1)}%`} hint={`vs ${periodLabel(previousPeriod(period))}`} tooltip={expenseKpiTooltips.growth} />
        <CostKpiCard label="Recurring Expenses" value={formatMoney(recurringTotal, currency)} hint={periodLabel(period)} tooltip={expenseKpiTooltips.recurring} />
        <CostKpiCard label="One-Time Expenses" value={formatMoney(oneTimeTotal, currency)} hint={periodLabel(period)} tooltip={expenseKpiTooltips.oneTime} />
      </CostKpiGrid>

      <section className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
        <Panel title="Expenses by Category">
          {categorySpend.size === 0 ? <EmptyState title="No category spend" body="Posted expenses appear here after they are saved." /> : <DonutChart slices={slicesFrom(categorySpend, categoryName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
        <Panel title="Expenses by Product">
          {productSpend.size === 0 ? <EmptyState title="No product allocation" body="Allocated expenses appear here for the selected month." /> : <DonutChart slices={slicesFrom(productSpend, productName)} currency={currency} onSelect={() => undefined} />}
        </Panel>
      </section>

      <CostFilterRow
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search Expenses"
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
        <Button variant="secondary" onClick={() => void exportExcel(`bayiq-expenses-${period}.xlsx`, exportRows, "Expenses")}>Export Excel</Button>
        {writable ? <Button onClick={() => start()}>Add Expense</Button> : <span className="text-sm text-[#667085]">Read only</span>}
      </CostActionRow>
      {writable ? (
        <FinanceImportCard
          title="Import expenses"
          instructions="Cost Type is One Time or Recurring. Blank Cost Type is One Time."
          templateName="bayiq-expense-import-template.xlsx"
          templateRows={EXPENSE_TEMPLATE_ROWS}
          previewColumns={["Date", "Name", "Category", "Amount", "Currency", "Product"]}
          previewRows={parsedImport.records.map((row) => [row.transactionDate, row.name, categoryName(row.categoryId), majorUnits(row.amountMinor), row.currency, allocationDisplayLabel(row.allocations, productName)])}
          errors={parsedImport.errors}
          pending={pending}
          onRows={(rows) => { setImportRows(rows); setImportSummary(""); }}
          onImport={() => void commitExpenseImport()}
        />
      ) : null}
      {importSummary ? <p className="text-sm text-[#667085]">{importSummary}</p> : null}
      {visible.length === 0 ? <EmptyState title="No expenses in this month" body="Posted expenses for the selected period appear here." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Date", "Name", "Category", "Amount", "Product", "Vendor", "Cost Type", ""].map((label) => <th key={label} className={label === "Amount" ? "w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap" : "px-3 py-3 font-medium"}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={record.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.name}</td>
                  <td className="px-3 py-3">{categoryName(record.categoryId)}</td>
                  <td className="w-[1%] px-3 py-3 text-right tabular-nums whitespace-nowrap">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3"><AllocationPills allocations={record.allocations} productName={productName} /></td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                  <td className="px-3 py-3">{COST_TYPE_LABEL[normalizeCostType(record.costType)]}{normalizeCostType(record.costType) === "recurring" && record.recurrenceStatus ? ` · ${RECURRENCE_STATUS_LABEL[normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") || "active"]}` : ""}</td>
                  <td className="px-3 py-3 text-right">
                    {writable && record.parent && (record.parent.lineIds ?? []).length > 0 && (!productHead || ownsAssignedProducts(profile, record.parent.productIds)) ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record.parent!)}>Edit</button>
                        {normalizeCostType(record.parent.costType) === "recurring" && normalizeRecurrenceStatus(record.parent.recurrenceStatus, "recurring") === "active" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record.parent!, "paused")}>Pause</button> : null}
                        {normalizeCostType(record.parent.costType) === "recurring" && normalizeRecurrenceStatus(record.parent.recurrenceStatus, "recurring") === "paused" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record.parent!, "active")}>Resume</button> : null}
                        {normalizeCostType(record.parent.costType) === "recurring" && normalizeRecurrenceStatus(record.parent.recurrenceStatus, "recurring") === "stopped" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record.parent!, "active")}>Reactivate</button> : null}
                        {normalizeCostType(record.parent.costType) === "recurring" && normalizeRecurrenceStatus(record.parent.recurrenceStatus, "recurring") !== "stopped" ? <button type="button" className="mr-3 text-[#344054]" onClick={() => void changeRecurrence(record.parent!, "stopped")}>Stop</button> : null}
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
      <Pagination page={Math.min(page, pageCount - 1)} pageCount={pageCount} total={filtered.length} onPage={setPage} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editing ? "Edit expense" : "Add expense"} description="Shared costs are stored once and split across products so they are not counted twice. Allocation percentages must total 100%." />
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Expense name" error={form.formState.errors.name?.message}><input className={controlClass} {...form.register("name")} /></Field>
              <Field label="Category" error={form.formState.errors.categoryId?.message}>
                <select className={controlClass} {...form.register("categoryId")}>{(categories.data ?? []).filter((category) => category.active).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
              </Field>
              <Field label="Amount" error={form.formState.errors.amount?.message}><input className={controlClass} {...form.register("amount")} /></Field>
              <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              <Field label="Expense date"><input type="date" className={controlClass} {...form.register("transactionDate")} /></Field>
              <Field label="Financial month"><input type="month" className={controlClass} {...form.register("financialPeriod")} /></Field>
              <Field label="Vendor"><input className={controlClass} {...form.register("vendor")} /></Field>
              <Field label="Cost Type">
                <select className={controlClass} {...form.register("costType")}>{COST_TYPES.map((type) => <option key={type} value={type}>{COST_TYPE_LABEL[type]}</option>)}</select>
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
              <Field label="Expense type">
                <select className={controlClass} {...form.register("expenseType")}>{EXPENSE_TYPES.filter((type) => !productHead || type !== "company").map((type) => <option key={type} value={type}>{EXPENSE_TYPE_LABEL[type]}</option>)}</select>
              </Field>
              <Field label="Description"><input className={controlClass} {...form.register("description")} /></Field>
              <Field label="Notes"><input className={controlClass} {...form.register("notes")} /></Field>
            </div>
            {payrollWarning ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Payroll belongs in Employee Costs. An amount here is added on top of payroll allocations.</p> : null}
            <AllocationEditor products={selectable} amountMinor={safeMinor(form.watch("amount"))} expenseType={watchedType} method={watchedType === "direct" ? "direct" : method} onMethod={setMethod} rows={rows} onRows={setRows} revenueWeights={weights} />
            <p className="text-xs text-[#667085]">Allocation method: {ALLOCATION_LABEL[watchedType === "direct" ? "direct" : method]}. {ALLOCATION_METHODS.length} methods are available.</p>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={pending} type="submit">{pending ? "Saving…" : "Save expense"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!confirm} onOpenChange={(next) => { if (!next) setConfirm(null); }} title="Remove this expense?" description="The record stays in history and drops out of active totals. Product allocations are removed with it." confirmLabel="Remove" destructive pending={pending} onConfirm={() => void remove()} />
    </div>
  );
}

function buildRows(input: {
  company: boolean;
  productHead: boolean;
  productId: string;
  parents: ExpenseRecord[];
  lines: ExpenseLine[];
}): ExpenseRow[] {
  if (input.company) {
    return input.parents
      .filter((record) => input.productId === "all" || record.productIds.includes(input.productId) || record.allocations.some((slice) => slice.productId === input.productId))
      .map((record) => parentRow(record, input.productId));
  }
  const owned = input.productHead
    ? input.parents.filter((record) => input.productId === "all" || record.productIds.includes(input.productId) || record.allocations.some((slice) => slice.productId === input.productId))
    : [];
  const ownedIds = new Set(owned.map((record) => record.id));
  const shared = groupLines(input.lines.filter((line) => !ownedIds.has(line.expenseId)), input.productId);
  return [...owned.map((record) => parentRow(record, input.productId)), ...shared];
}

function parentRow(record: ExpenseRecord, productId: string): ExpenseRow {
  return {
    id: record.id,
    transactionDate: record.transactionDate,
    name: record.name,
    categoryId: record.categoryId,
    amountMinor: productId === "all" ? record.amountMinor : allocatedAmount(record, productId),
    currency: record.currency,
    vendor: record.vendor,
    description: record.description,
    notes: record.notes,
    costType: record.costType,
    recurrenceStatus: record.recurrenceStatus,
    allocations: record.allocations.map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
    parent: record,
  };
}

function allocatedAmount(record: ExpenseRecord, productId: string): number {
  return record.allocations.find((slice) => slice.productId === productId)?.amountMinor ?? 0;
}

function scopedExpenseRows(company: boolean, productId: string, parents: ExpenseRecord[], lines: ExpenseLine[]): { categoryId: string; amountMinor: number; costType?: CostType; productId: string | null; allocations: { productId: string; amountMinor: number }[] }[] {
  if (company && productId === "all") {
    return parents.map((record) => ({
      categoryId: record.categoryId,
      amountMinor: record.amountMinor,
      costType: record.costType,
      productId: record.productId,
      allocations: record.allocations.map((slice) => ({ productId: slice.productId, amountMinor: slice.amountMinor })),
    }));
  }
  if (company) {
    return parents
      .filter((record) => record.productIds.includes(productId) || record.allocations.some((slice) => slice.productId === productId))
      .map((record) => ({
        categoryId: record.categoryId,
        amountMinor: allocatedAmount(record, productId),
        costType: record.costType,
        productId,
        allocations: record.allocations.filter((slice) => slice.productId === productId).map((slice) => ({ productId: slice.productId, amountMinor: slice.amountMinor })),
      }))
      .filter((record) => record.amountMinor !== 0);
  }
  return lines.map((record) => ({
    categoryId: record.categoryId,
    amountMinor: record.amountMinor,
    costType: record.costType,
    productId: record.productId,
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

function groupLines(lines: ExpenseLine[], productId: string): ExpenseRow[] {
  const groups = new Map<string, ExpenseLine[]>();
  for (const line of lines) {
    const current = groups.get(line.expenseId) ?? [];
    current.push(line);
    groups.set(line.expenseId, current);
  }
  return [...groups.entries()].map(([id, group]) => {
    const first = group[0]!;
    const visible = productId === "all" ? group : group.filter((line) => line.productId === productId);
    return {
      id,
      transactionDate: first.transactionDate,
      name: first.name,
      categoryId: first.categoryId,
      amountMinor: visible.reduce((sum, line) => sum + line.amountMinor, 0),
      currency: first.currency,
      vendor: first.vendor,
      description: first.description,
      notes: "",
      costType: first.costType,
      allocations: visible.map((line) => ({ productId: line.productId, amountMinor: line.amountMinor })),
      parent: null,
    };
  });
}

function matchesFilters(
  record: ExpenseRow,
  search: string,
  categoryFilter: string,
  vendorFilter: string,
  billingTypeFilter: string,
  categoryName: (id: string) => string,
  productName: (id: string) => string,
): boolean {
  if (categoryFilter !== "all" && record.categoryId !== categoryFilter) return false;
  if (vendorFilter !== "all" && record.vendor !== vendorFilter) return false;
  if (billingTypeFilter !== "all" && normalizeCostType(record.costType) !== billingTypeFilter) return false;
  const needle = search.toLowerCase();
  if (!needle) return true;
  return `${record.name} ${record.vendor} ${categoryName(record.categoryId)} ${record.description} ${record.notes} ${record.allocations.map((item) => productName(item.productId)).join(" ")}`.toLowerCase().includes(needle);
}

function safeMinor(value: string): number | null {
  try {
    return parseMoneyToMinor(value);
  } catch {
    return null;
  }
}
