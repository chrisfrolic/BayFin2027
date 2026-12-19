import { shiftPeriod } from "./periods";
import type { CostType, ExpenseRecord, ExpenseSeriesTemplate, RecurrenceStatus } from "./types";

export function normalizeCostType(value: unknown): CostType {
  return value === "recurring" ? "recurring" : "one_time";
}

export function normalizeRecurrenceStatus(value: unknown, costType: CostType): RecurrenceStatus | "" {
  if (costType !== "recurring") return "";
  if (value === "paused" || value === "stopped" || value === "active") return value;
  return "active";
}

export function isRecurringSource(record: Pick<ExpenseRecord, "id" | "costType" | "recurringSourceId">): boolean {
  return normalizeCostType(record.costType) === "recurring" && (!record.recurringSourceId || record.recurringSourceId === record.id);
}

export function recurringOccurrenceId(sourceId: string, period: string): string {
  return `${sourceId}_${period}`;
}

export function daysInPeriod(period: string): number {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function occurrenceDate(period: string, day: number): string {
  const clamped = Math.min(Math.max(1, day), daysInPeriod(period));
  return `${period}-${String(clamped).padStart(2, "0")}`;
}

export function seriesFromExpense(record: ExpenseRecord): ExpenseSeriesTemplate {
  if (record.series) return record.series;
  const day = Number(record.transactionDate.slice(8, 10));
  return {
    name: record.name,
    categoryId: record.categoryId,
    amountMinor: record.amountMinor,
    currency: record.currency,
    vendor: record.vendor,
    description: record.description,
    notes: record.notes,
    expenseType: record.expenseType,
    allocationMethod: record.allocationMethod,
    allocations: record.allocations,
    transactionDay: Number.isInteger(day) && day > 0 ? day : 1,
  };
}

export function recurrenceAppliesToPeriod(record: ExpenseRecord, period: string): boolean {
  if (!isRecurringSource(record) || record.status !== "posted") return false;
  if (normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") !== "active") return false;
  const start = record.recurrenceStartMonth || record.financialPeriod;
  if (period < start) return false;
  const endDate = record.recurrenceEndDate ?? "";
  if (endDate && period > endDate.slice(0, 7)) return false;
  if (endDate && occurrenceDate(period, seriesFromExpense(record).transactionDay) > endDate) return false;
  return true;
}

export function periodsToGenerate(record: ExpenseRecord, throughPeriod: string, fromPeriod = record.recurrenceResumeMonth): string[] {
  const start = record.recurrenceStartMonth || record.financialPeriod;
  if (!recurrenceAppliesToPeriod(record, start) && normalizeRecurrenceStatus(record.recurrenceStatus, normalizeCostType(record.costType)) !== "active") {
    return [];
  }
  const periods: string[] = [];
  let cursor = shiftPeriod(start, 1);
  if (fromPeriod && fromPeriod > cursor) cursor = fromPeriod;
  for (let guard = 0; guard < 36; guard += 1) {
    if (cursor > throughPeriod) break;
    if (recurrenceAppliesToPeriod(record, cursor)) periods.push(cursor);
    cursor = shiftPeriod(cursor, 1);
  }
  return periods;
}

export function buildRecurringOccurrence(source: ExpenseRecord, period: string, actor: string, now: string): ExpenseRecord {
  const series = seriesFromExpense(source);
  const allocations = series.allocations.map((slice) => ({ ...slice }));
  return {
    id: recurringOccurrenceId(source.id, period),
    name: series.name,
    categoryId: series.categoryId,
    amountMinor: series.amountMinor,
    currency: series.currency,
    transactionDate: occurrenceDate(period, series.transactionDay),
    financialPeriod: period,
    vendor: series.vendor,
    productId: series.expenseType === "direct" ? allocations[0]?.productId ?? null : null,
    productIds: allocations.map((slice) => slice.productId),
    description: series.description,
    expenseType: series.expenseType,
    allocationMethod: series.allocationMethod,
    allocations,
    allocationTotalMinor: allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
    lineIds: allocations.map((slice) => `${recurringOccurrenceId(source.id, period)}_${slice.productId}`),
    notes: series.notes,
    illustrative: source.illustrative,
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
    status: "posted",
    costType: "recurring",
    recurrenceStartMonth: source.recurrenceStartMonth || source.financialPeriod,
    recurrenceEndDate: source.recurrenceEndDate ?? "",
    recurrenceStatus: "active",
    recurrenceResumeMonth: source.recurrenceResumeMonth ?? "",
    recurringSourceId: source.id,
    monthOverride: false,
  };
}

export function parseCostTypeLabel(value: string): CostType {
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!normalized || normalized === "one_time" || normalized === "onetime" || normalized === "one") return "one_time";
  if (normalized === "recurring" || normalized === "recur") return "recurring";
  throw new Error("Cost Type must be One Time or Recurring.");
}
