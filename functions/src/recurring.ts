import { getFirestore } from "firebase-admin/firestore";
import { buildRecurringOccurrence, isRecurringSource, isSeriesOccurrence, normalizeRecurrenceStatus, occurrenceFromSeries, periodsToGenerate, recurringOccurrenceId } from "../../shared/recurring-expenses";
import { normalizeMarketingChannel } from "../../shared/marketing";
import { aiCostTypeFromBilling, normalizeAiBillingPeriod, normalizeAiBillingType } from "../../shared/ai-costs";
import type { AiCostRecord, ExpenseRecord, MarketingCostRecord } from "../../shared/types";
import { recomputePeriod } from "./recompute";

function occurrencePayload(next: ExpenseRecord): Omit<ExpenseRecord, "id"> {
  const payload = { ...next };
  delete (payload as { id?: string }).id;
  return payload;
}

function linePayload(next: ExpenseRecord, slice: ExpenseRecord["allocations"][number]) {
  return {
    expenseId: next.id,
    productId: slice.productId,
    categoryId: next.categoryId,
    name: next.name,
    amountMinor: slice.amountMinor,
    totalAmountMinor: slice.amountMinor,
    currency: next.currency,
    transactionDate: next.transactionDate,
    financialPeriod: next.financialPeriod,
    vendor: next.vendor,
    description: next.description,
    illustrative: next.illustrative,
    status: "posted" as const,
    costType: "recurring" as const,
  };
}

async function writeOccurrence(next: ExpenseRecord, previousLineIds: string[]): Promise<void> {
  const db = getFirestore();
  const batch = db.batch();
  batch.set(db.collection("expenses").doc(next.id), occurrencePayload(next));
  const nextLineIds = new Set(next.lineIds);
  for (const lineId of previousLineIds) {
    if (!nextLineIds.has(lineId)) batch.update(db.collection("expense_lines").doc(lineId), { status: "void" });
  }
  for (const slice of next.allocations) {
    batch.set(db.collection("expense_lines").doc(`${next.id}_${slice.productId}`), linePayload(next, slice));
  }
  await batch.commit();
}

export async function generateRecurringExpenses(throughPeriod: string): Promise<number> {
  const db = getFirestore();
  const snap = await db.collection("expenses").where("costType", "==", "recurring").get();
  const records = snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<ExpenseRecord, "id">) }));
  const now = new Date().toISOString();
  let created = 0;
  const touched = new Set<string>();
  for (const source of records) {
    if (!isRecurringSource(source) || normalizeRecurrenceStatus(source.recurrenceStatus, "recurring") !== "active") continue;
    const related = records.filter((item) => isSeriesOccurrence(item, source.id));
    for (const period of periodsToGenerate(source, throughPeriod)) {
      const posted = related.find((item) => item.financialPeriod === period && item.status === "posted");
      if (posted) continue;
      const id = recurringOccurrenceId(source.id, period);
      const existing = related.find((item) => item.id === id) ?? null;
      if (existing?.status === "posted" || existing?.monthOverride === true) continue;
      const next = existing
        ? occurrenceFromSeries(source, existing, existing.createdBy || "system", now)
        : buildRecurringOccurrence(source, period, "system", now);
      await writeOccurrence(next, existing?.lineIds ?? []);
      created += 1;
      touched.add(`${next.currency}|${period}`);
    }
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
  created += await generateRecurringMarketingCosts(throughPeriod);
  created += await generateRecurringAiCosts(throughPeriod);
  return created;
}

function marketingOccurrencePayload(next: MarketingCostRecord): Omit<MarketingCostRecord, "id"> {
  const payload = { ...next };
  delete (payload as { id?: string }).id;
  return payload;
}

function marketingLinePayload(next: MarketingCostRecord, slice: MarketingCostRecord["allocations"][number]) {
  return {
    expenseId: next.id,
    marketingCostId: next.id,
    productId: slice.productId,
    categoryId: next.categoryId,
    name: next.name,
    amountMinor: slice.amountMinor,
    totalAmountMinor: slice.amountMinor,
    currency: next.currency,
    transactionDate: next.transactionDate,
    financialPeriod: next.financialPeriod,
    vendor: next.vendor,
    description: next.description,
    illustrative: next.illustrative,
    status: "posted" as const,
    costType: "recurring" as const,
    channel: normalizeMarketingChannel(next.channel),
    campaignName: next.campaignName ?? "",
  };
}

async function writeMarketingOccurrence(next: MarketingCostRecord, previousLineIds: string[]): Promise<void> {
  const db = getFirestore();
  const batch = db.batch();
  batch.set(db.collection("marketing_costs").doc(next.id), marketingOccurrencePayload(next));
  const nextLineIds = new Set(next.lineIds);
  for (const lineId of previousLineIds) {
    if (!nextLineIds.has(lineId)) batch.update(db.collection("marketing_cost_lines").doc(lineId), { status: "void" });
  }
  for (const slice of next.allocations) {
    batch.set(db.collection("marketing_cost_lines").doc(`${next.id}_${slice.productId}`), marketingLinePayload(next, slice));
  }
  await batch.commit();
}

export async function generateRecurringMarketingCosts(throughPeriod: string): Promise<number> {
  const db = getFirestore();
  const snap = await db.collection("marketing_costs").where("costType", "==", "recurring").get();
  const records = snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<MarketingCostRecord, "id">) }));
  const now = new Date().toISOString();
  let created = 0;
  const touched = new Set<string>();
  for (const source of records) {
    if (!isRecurringSource(source) || normalizeRecurrenceStatus(source.recurrenceStatus, "recurring") !== "active") continue;
    const related = records.filter((item) => isSeriesOccurrence(item, source.id));
    for (const period of periodsToGenerate(source, throughPeriod)) {
      const posted = related.find((item) => item.financialPeriod === period && item.status === "posted");
      if (posted) continue;
      const id = recurringOccurrenceId(source.id, period);
      const existing = related.find((item) => item.id === id) ?? null;
      if (existing?.status === "posted" || existing?.monthOverride === true) continue;
      const built = existing
        ? occurrenceFromSeries(source, existing, existing.createdBy || "system", now)
        : buildRecurringOccurrence(source, period, "system", now);
      const next: MarketingCostRecord = { ...built, channel: normalizeMarketingChannel(source.channel), campaignName: source.campaignName ?? "" };
      await writeMarketingOccurrence(next, existing?.lineIds ?? []);
      created += 1;
      touched.add(`${next.currency}|${period}`);
    }
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
  return created;
}

function aiOccurrencePayload(next: AiCostRecord): Omit<AiCostRecord, "id"> {
  const payload = { ...next };
  delete (payload as { id?: string }).id;
  return payload;
}

function aiLinePayload(next: AiCostRecord, slice: AiCostRecord["allocations"][number]) {
  const billingType = normalizeAiBillingType(next.billingType);
  return {
    expenseId: next.id,
    aiCostId: next.id,
    productId: slice.productId,
    categoryId: next.categoryId,
    name: next.name,
    amountMinor: slice.amountMinor,
    totalAmountMinor: slice.amountMinor,
    currency: next.currency,
    transactionDate: next.transactionDate,
    financialPeriod: next.financialPeriod,
    vendor: next.vendor,
    description: next.description,
    illustrative: next.illustrative,
    status: "posted" as const,
    costType: "recurring" as const,
    provider: typeof next.provider === "string" ? next.provider : "",
    platformName: next.platformName || next.name,
    billingType,
    billingPeriod: normalizeAiBillingPeriod(next.billingPeriod, billingType),
  };
}

async function writeAiOccurrence(next: AiCostRecord, previousLineIds: string[]): Promise<void> {
  const db = getFirestore();
  const batch = db.batch();
  batch.set(db.collection("ai_costs").doc(next.id), aiOccurrencePayload(next));
  const nextLineIds = new Set(next.lineIds);
  for (const lineId of previousLineIds) {
    if (!nextLineIds.has(lineId)) batch.update(db.collection("ai_cost_lines").doc(lineId), { status: "void" });
  }
  for (const slice of next.allocations) {
    batch.set(db.collection("ai_cost_lines").doc(`${next.id}_${slice.productId}`), aiLinePayload(next, slice));
  }
  await batch.commit();
}

export async function generateRecurringAiCosts(throughPeriod: string): Promise<number> {
  const db = getFirestore();
  const snap = await db.collection("ai_costs").where("costType", "==", "recurring").get();
  const records = snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<AiCostRecord, "id">) }));
  const now = new Date().toISOString();
  let created = 0;
  const touched = new Set<string>();
  for (const source of records) {
    if (normalizeAiBillingType(source.billingType) !== "recurring") continue;
    if (!isRecurringSource(source) || normalizeRecurrenceStatus(source.recurrenceStatus, "recurring") !== "active") continue;
    const related = records.filter((item) => isSeriesOccurrence(item, source.id));
    for (const period of periodsToGenerate(source, throughPeriod)) {
      const posted = related.find((item) => item.financialPeriod === period && item.status === "posted");
      if (posted) continue;
      const id = recurringOccurrenceId(source.id, period);
      const existing = related.find((item) => item.id === id) ?? null;
      if (existing?.status === "posted" || existing?.monthOverride === true) continue;
      const built = existing
        ? occurrenceFromSeries(source, existing, existing.createdBy || "system", now)
        : buildRecurringOccurrence(source, period, "system", now);
      const billingType = normalizeAiBillingType(source.billingType);
      const next: AiCostRecord = {
        ...built,
        provider: typeof source.provider === "string" ? source.provider : "",
        platformName: source.platformName || source.name,
        billingType,
        billingPeriod: normalizeAiBillingPeriod(source.billingPeriod, billingType),
        costType: aiCostTypeFromBilling(billingType),
      };
      await writeAiOccurrence(next, existing?.lineIds ?? []);
      created += 1;
      touched.add(`${next.currency}|${period}`);
    }
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
  return created;
}
