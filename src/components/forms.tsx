import { FinanceInputError, minorToInput, parseMoneyToMinor } from "@shared/money";
import { prepareAllocation } from "@shared/finance";
import type { AllocationMethod, AllocationSlice, ExpenseType, Product } from "@shared/types";
import type { ReactNode } from "react";
import { ALLOCATION_LABEL } from "@/lib/labels";
import { controlClass, errorMessage } from "@/lib/utils";

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[#344054]">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-rose-700">{error}</span> : hint ? <span className="mt-1 block text-xs text-[#667085]">{hint}</span> : null}
    </label>
  );
}

export interface AllocationRow {
  productId: string;
  percent: string;
  amount: string;
}

export function emptyRow(): AllocationRow {
  return { productId: "", percent: "", amount: "" };
}

function percentToBps(value: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) throw new FinanceInputError("Enter allocation percentages with up to 2 decimals.");
  return Math.round(Number(value) * 100);
}

export function rowsToAllocation(input: {
  amountMinor: number;
  expenseType: ExpenseType;
  method: AllocationMethod;
  rows: AllocationRow[];
  revenueWeights: { productId: string; weight: number }[];
}): AllocationSlice[] {
  const rows = input.rows.filter((row) => row.productId);
  if (rows.length === 0) {
    if (input.expenseType === "company") return [];
    throw new FinanceInputError("Choose at least one product.");
  }
  if (input.expenseType === "direct") {
    if (!rows[0]) throw new FinanceInputError("Choose the product that owns this expense.");
    return prepareAllocation({ amountMinor: input.amountMinor, method: "direct", rows: [{ productId: rows[0].productId }] });
  }
  if (input.method === "equal") {
    return prepareAllocation({ amountMinor: input.amountMinor, method: "equal", rows: rows.map((row) => ({ productId: row.productId })) });
  }
  if (input.method === "revenue") {
    return prepareAllocation({
      amountMinor: input.amountMinor,
      method: "revenue",
      rows: rows.map((row) => ({ productId: row.productId })),
      revenueWeights: input.revenueWeights,
    });
  }
  if (input.method === "manual") {
    if (rows.some((row) => row.amount.trim() === "")) throw new FinanceInputError("Enter an allocated amount for each product.");
    return prepareAllocation({
      amountMinor: input.amountMinor,
      method: "manual",
      rows: rows.map((row) => ({ productId: row.productId, amountMinor: parseMoneyToMinor(row.amount) })),
    });
  }
  if (rows.some((row) => row.percent.trim() === "")) {
    if (rows.length === 1) {
      return prepareAllocation({
        amountMinor: input.amountMinor,
        method: "percentage",
        rows: [{ productId: rows[0].productId, percentBps: 10_000 }],
      });
    }
    throw new FinanceInputError("Enter an allocation percentage for every selected product.");
  }
  return prepareAllocation({
    amountMinor: input.amountMinor,
    method: "percentage",
    rows: rows.map((row) => ({ productId: row.productId, percentBps: percentToBps(row.percent) })),
  });
}

export function AllocationEditor({
  products,
  amountMinor,
  expenseType,
  method,
  onMethod,
  rows,
  onRows,
  revenueWeights,
  lockMethod = false,
}: {
  products: Product[];
  amountMinor: number | null;
  expenseType: ExpenseType;
  method: AllocationMethod;
  onMethod: (method: AllocationMethod) => void;
  rows: AllocationRow[];
  onRows: (rows: AllocationRow[]) => void;
  revenueWeights: { productId: string; weight: number }[];
  lockMethod?: boolean;
}) {
  const choices = products.filter((product) => !product.archived || rows.some((row) => row.productId === product.id));
  let preview: AllocationSlice[] = [];
  let previewError = "";
  if (amountMinor != null && (expenseType !== "company" || rows.some((row) => row.productId))) {
    try {
      preview = rowsToAllocation({ amountMinor, expenseType, method, rows, revenueWeights });
    } catch (error) {
      previewError = errorMessage(error);
    }
  }
  const bps = preview.reduce((sum, slice) => sum + slice.percentBps, 0);
  const update = (index: number, patch: Partial<AllocationRow>) => onRows(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));

  return (
    <div className="rounded-xl border border-[#E6E8EF] bg-[#F8F9FC] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-[#12141A]">Allocation</p>
        {expenseType !== "direct" && !lockMethod ? (
          <select className={`${controlClass} max-w-56`} value={method} onChange={(event) => onMethod(event.target.value as AllocationMethod)}>
            {Object.entries(ALLOCATION_LABEL)
              .filter(([key]) => key !== "direct")
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
        ) : (
          <span className="text-xs text-[#667085]">{expenseType === "direct" ? "Direct expenses are assigned to one product." : "Percentage allocation"}</span>
        )}
      </div>
      <div className="space-y-2">
        {rows.map((row, index) => {
          const slice = preview.find((item) => item.productId === row.productId);
          return (
            <div key={index} className="grid gap-2 md:grid-cols-[1fr_120px_140px_auto]">
              <select className={controlClass} value={row.productId} onChange={(event) => update(index, { productId: event.target.value })}>
                <option value="">Select product</option>
                {choices.map((product) => (
                  <option key={product.id} value={product.id} disabled={rows.some((other, otherIndex) => otherIndex !== index && other.productId === product.id)}>
                    {product.name}
                  </option>
                ))}
              </select>
              {method === "percentage" && expenseType !== "direct" ? (
                <input className={controlClass} inputMode="decimal" placeholder="%" value={row.percent} onChange={(event) => update(index, { percent: event.target.value })} />
              ) : (
                <div className={`${controlClass} flex items-center bg-white text-[#667085]`}>{slice ? `${(slice.percentBps / 100).toFixed(2)}%` : "—"}</div>
              )}
              {method === "manual" && expenseType !== "direct" ? (
                <input className={controlClass} inputMode="decimal" placeholder="0.00" value={row.amount} onChange={(event) => update(index, { amount: event.target.value })} />
              ) : (
                <div className={`${controlClass} flex items-center bg-white tabular-nums`}>{slice ? minorToInput(slice.amountMinor) : "—"}</div>
              )}
              {expenseType !== "direct" ? (
                <button type="button" className="h-10 px-2 text-sm text-rose-700" onClick={() => onRows(rows.filter((_, rowIndex) => rowIndex !== index))}>
                  Remove
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {expenseType !== "direct" ? (
          <button type="button" className="text-sm font-medium text-[#6D28D9]" onClick={() => onRows([...rows, emptyRow()])}>
            Add product
          </button>
        ) : null}
        {expenseType !== "direct" ? (
          <button
            type="button"
            className="text-sm font-medium text-[#6D28D9]"
            onClick={() => onRows(choices.filter((product) => !product.archived).map((product) => ({ productId: product.id, percent: "", amount: "" })))}
          >
            Use all active products
          </button>
        ) : null}
      </div>
      <p className={`mt-3 text-xs ${previewError ? "text-rose-700" : "text-[#667085]"}`}>
        {previewError || (preview.length === 0 && expenseType === "company" ? "No product selected. This cost stays unallocated." : `Allocated ${bps / 100}% · amounts are stored in cents and rounded so they sum to the total.`)}
      </p>
    </div>
  );
}
