import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { formatMoney, minorToInput, parseMoneyToMinor } from "@shared/money";
import { ALLOCATION_METHODS, CURRENCIES, EXPENSE_TYPES, type AllocationMethod, type ExpenseRecord, type ExpenseType } from "@shared/types";
import { AllocationEditor, emptyRow, Field, rowsToAllocation, type AllocationRow } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { exportCsv, exportExcel, majorUnits } from "@/lib/export";
import { ALLOCATION_LABEL, EXPENSE_TYPE_LABEL } from "@/lib/labels";
import { canWriteFinancials, hasCompanyAccess } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { getSummary, listCategories, listExpenseLines, listExpenses, listProducts, newId, saveExpense, voidExpense } from "@/services/api";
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
});

export default function ExpensesPage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const company = profile ? hasCompanyAccess(profile) : false;
  const writable = profile ? canWriteFinancials(profile.role) : false;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [confirm, setConfirm] = useState<ExpenseRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [method, setMethod] = useState<AllocationMethod>("percentage");
  const [rows, setRows] = useState<AllocationRow[]>([emptyRow()]);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const expenses = useQuery({ queryKey: ["expenses", currency, period], enabled: !!profile && company, queryFn: () => listExpenses(currency, period) });
  const lines = useQuery({
    queryKey: ["expense-lines", currency, period, productId, profile?.productIds.join("|")],
    enabled: !!profile && !(company && productId === "all"),
    queryFn: () => listExpenseLines(currency, period, productId === "all" ? profile?.productIds ?? [] : [productId]),
  });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { expenseType: "direct" as ExpenseType, currency, financialPeriod: period, name: "", categoryId: "", amount: "", transactionDate: "", vendor: "", description: "", notes: "" } });
  const watchedPeriod = form.watch("financialPeriod") || period;
  const watchedType = form.watch("expenseType");
  const watchedCategory = form.watch("categoryId");
  const summary = useQuery({ queryKey: ["summary", currency, watchedPeriod, "weights"], enabled: open && company, queryFn: () => getSummary(currency, watchedPeriod, null) });
  const weights = (summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) }));
  const categoryName = (id: string) => categories.data?.find((category) => category.id === id)?.name ?? id;
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const usingParents = company && productId === "all";
  const tableRows = useMemo(() => {
    const query = search.toLowerCase();
    if (usingParents) {
      return (expenses.data ?? []).filter((record) => record.status === "posted" && `${record.name} ${record.vendor} ${record.description}`.toLowerCase().includes(query));
    }
    return (lines.data ?? []).filter((record) => record.status === "posted" && record.name.toLowerCase().includes(query)).map((record) => ({
      ...record,
      allocations: [],
      lineIds: [],
      notes: "",
      expenseType: "direct" as const,
      allocationMethod: "direct" as const,
      allocationTotalMinor: record.amountMinor,
      productIds: [record.productId],
      createdBy: "",
      createdAt: "",
      updatedAt: "",
    }));
  }, [usingParents, expenses.data, lines.data, search]);
  const pageCount = Math.max(1, Math.ceil(tableRows.length / 25));
  const visible = tableRows.slice(page * 25, page * 25 + 25);
  const exportRows = tableRows.map((record) => ({
    Date: record.transactionDate,
    Name: record.name,
    Category: categoryName(record.categoryId),
    Amount: majorUnits(record.amountMinor),
    Currency: record.currency,
    Product: "productId" in record && record.productId ? productName(record.productId) : "productIds" in record ? record.productIds.map(productName).join(", ") : "",
    Vendor: record.vendor,
    Description: record.description,
  }));

  function start(record?: ExpenseRecord) {
    setEditing(record ?? null);
    setMethod(record?.allocationMethod ?? (record?.expenseType === "direct" ? "direct" : "percentage"));
    setRows(record && record.allocations.length > 0 ? record.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) : [emptyRow()]);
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

  if (!profile) return null;
  if ((usingParents ? expenses.isLoading : lines.isLoading)) return <LoadingBlock />;
  if (expenses.error || lines.error) return <ErrorNote message={errorMessage(expenses.error ?? lines.error)} />;
  const selectable = (products.data ?? []).filter((product) => !product.archived);
  const payrollWarning = /employee/i.test(categoryName(watchedCategory));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search expenses" className={`${controlClass} max-w-xs`} />
        <Button variant="secondary" onClick={() => exportCsv(`bayiq-expenses-${period}.csv`, exportRows)}>Export CSV</Button>
        <Button variant="secondary" onClick={() => exportExcel(`bayiq-expenses-${period}.xlsx`, exportRows, "Expenses")}>Export Excel</Button>
        {writable && usingParents ? <Button onClick={() => start()}>Add expense</Button> : null}
        {writable && !usingParents ? <span className="text-sm text-[#667085]">Choose All products to edit shared expenses.</span> : null}
        {!writable ? <span className="text-sm text-[#667085]">Read only</span> : null}
      </div>
      {visible.length === 0 ? <EmptyState title="No expenses in this month" body="Posted expenses for the selected period appear here." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Date", "Name", "Category", "Amount", "Product", "Vendor", ""].map((label) => <th key={label} className="px-3 py-3 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={record.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{record.transactionDate}</td>
                  <td className="px-3 py-3">{record.name}</td>
                  <td className="px-3 py-3">{categoryName(record.categoryId)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatMoney(record.amountMinor, record.currency)}</td>
                  <td className="px-3 py-3">{record.productIds.length > 0 ? record.productIds.map(productName).join(", ") : "Unallocated"}</td>
                  <td className="px-3 py-3">{record.vendor || "—"}</td>
                  <td className="px-3 py-3 text-right">
                    {writable && usingParents && "lineIds" in record ? (
                      <>
                        <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => start(record as ExpenseRecord)}>Edit</button>
                        <button type="button" className="text-rose-700" onClick={() => setConfirm(record as ExpenseRecord)}>Remove</button>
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
          <DialogHeader title={editing ? "Edit expense" : "Add expense"} description="Shared costs are stored once and split across products so they are not counted twice." />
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
              <Field label="Expense type">
                <select className={controlClass} {...form.register("expenseType")}>{EXPENSE_TYPES.map((type) => <option key={type} value={type}>{EXPENSE_TYPE_LABEL[type]}</option>)}</select>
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

function safeMinor(value: string): number | null {
  try {
    return parseMoneyToMinor(value);
  } catch {
    return null;
  }
}
