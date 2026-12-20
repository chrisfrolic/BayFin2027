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

export function seriesTemplateFromExpense(record: Pick<ExpenseRecord, "name" | "categoryId" | "amountMinor" | "currency" | "vendor" | "description" | "notes" | "expenseType" | "allocationMethod" | "allocations" | "transactionDate">): ExpenseSeriesTemplate {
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
    allocations: record.allocations.map((slice) => ({ ...slice })),
    transactionDay: Number.isInteger(day) && day > 0 ? day : 1,
  };
}

export function seriesFromExpense(record: ExpenseRecord): ExpenseSeriesTemplate {
  if (record.series) {
    return {
      ...record.series,
      allocations: record.series.allocations.map((slice) => ({ ...slice })),
    };
  }
  return seriesTemplateFromExpense(record);
}

export function periodWithinRecurrence(record: ExpenseRecord, period: string): boolean {
  if (!isRecurringSource(record) || record.status !== "posted") return false;
  const start = record.recurrenceStartMonth || record.financialPeriod;
  if (period < start) return false;
  const endDate = record.recurrenceEndDate ?? "";
  if (endDate && period > endDate.slice(0, 7)) return false;
  if (endDate && occurrenceDate(period, seriesFromExpense(record).transactionDay) > endDate) return false;
  return true;
}

export function recurrenceAppliesToPeriod(record: ExpenseRecord, period: string): boolean {
  if (normalizeRecurrenceStatus(record.recurrenceStatus, "recurring") !== "active") return false;
  return periodWithinRecurrence(record, period);
}

export function periodsToGenerate(record: ExpenseRecord, throughPeriod: string, fromPeriod = record.recurrenceResumeMonth): string[] {
  if (normalizeRecurrenceStatus(record.recurrenceStatus, normalizeCostType(record.costType)) !== "active") return [];
  const start = record.recurrenceStartMonth || record.financialPeriod;
  const periods: string[] = [];
  let cursor = start;
  if (fromPeriod && fromPeriod > cursor) cursor = fromPeriod;
  for (let guard = 0; guard < 240; guard += 1) {
    if (cursor > throughPeriod) break;
    if (cursor !== record.financialPeriod && recurrenceAppliesToPeriod(record, cursor)) periods.push(cursor);
    cursor = shiftPeriod(cursor, 1);
  }
  return periods;
}

export function isSeriesOccurrence(record: Pick<ExpenseRecord, "id" | "financialPeriod" | "recurringSourceId">, sourceId: string): boolean {
  return record.id !== sourceId && (record.recurringSourceId === sourceId || record.id === recurringOccurrenceId(sourceId, record.financialPeriod));
}

export function occurrenceFromSeries(source: ExpenseRecord, existing: ExpenseRecord, actor: string, now: string): ExpenseRecord {
  const built = buildRecurringOccurrence(source, existing.financialPeriod, existing.createdBy || actor, now);
  return {
    ...built,
    id: existing.id,
    lineIds: built.allocations.map((slice) => `${existing.id}_${slice.productId}`),
    createdAt: existing.createdAt,
    createdBy: existing.createdBy,
    illustrative: existing.illustrative,
  };
}

export interface RecurringFuturePlan {
  template: ExpenseSeriesTemplate;
  nextSource: ExpenseRecord;
  updateSourceRecord: boolean;
  occurrenceWrites: ExpenseRecord[];
  occurrenceVoids: ExpenseRecord[];
  createPeriods: string[];
}

export function planRecurringFutureUpdate(source: ExpenseRecord, edited: ExpenseRecord, related: ExpenseRecord[], throughPeriod: string, actor: string, now: string): RecurringFuturePlan {
  const fromPeriod = edited.financialPeriod;
  const template = seriesTemplateFromExpense(edited);
  const nextSource: ExpenseRecord = {
    ...source,
    series: template,
    recurrenceStartMonth: edited.recurrenceStartMonth || source.recurrenceStartMonth || source.financialPeriod,
    recurrenceEndDate: edited.recurrenceEndDate ?? "",
    recurrenceStatus: normalizeRecurrenceStatus(edited.recurrenceStatus, "recurring") || "active",
    recurrenceResumeMonth: edited.recurrenceResumeMonth ?? source.recurrenceResumeMonth ?? "",
    costType: "recurring",
    status: "posted",
  };
  const occurrences = related.filter((item) => isSeriesOccurrence(item, source.id));
  const byPeriod = new Map<string, ExpenseRecord[]>();
  for (const item of occurrences) {
    const group = byPeriod.get(item.financialPeriod) ?? [];
    group.push(item);
    byPeriod.set(item.financialPeriod, group);
  }
  const occurrenceWrites: ExpenseRecord[] = [];
  const occurrenceVoids: ExpenseRecord[] = [];
  const keptPeriods = new Set<string>();
  for (const [period, group] of byPeriod) {
    if (period < fromPeriod) {
      if (group.some((item) => item.status === "posted")) keptPeriods.add(period);
      continue;
    }
    const preferred = group.find((item) => item.id === recurringOccurrenceId(source.id, period)) ?? group[0];
    for (const item of group) {
      if (item.id !== preferred.id && item.status === "posted" && item.monthOverride !== true) occurrenceVoids.push(item);
    }
    if (preferred.monthOverride === true) {
      if (preferred.status === "posted") keptPeriods.add(period);
      continue;
    }
    const applies = period !== nextSource.financialPeriod && periodWithinRecurrence(nextSource, period);
    if (!applies) {
      if (preferred.status === "posted") occurrenceVoids.push(preferred);
      continue;
    }
    occurrenceWrites.push(occurrenceFromSeries(nextSource, preferred, actor, now));
    keptPeriods.add(period);
  }
  const createPeriods: string[] = [];
  if (normalizeRecurrenceStatus(nextSource.recurrenceStatus, "recurring") === "active") {
    for (const period of periodsToGenerate(nextSource, throughPeriod)) {
      if (period < fromPeriod || keptPeriods.has(period)) continue;
      createPeriods.push(period);
    }
  }
  return {
    template,
    nextSource,
    updateSourceRecord: source.financialPeriod >= fromPeriod,
    occurrenceWrites,
    occurrenceVoids,
    createPeriods,
  };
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
