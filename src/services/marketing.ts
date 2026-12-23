import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from "firebase/firestore";
import { defaultMarketingCategories, normalizeMarketingChannel } from "@shared/marketing";
import { buildRecurringOccurrence, isRecurringSource, isSeriesOccurrence, normalizeCostType, normalizeRecurrenceStatus, occurrenceFromSeries, periodsToGenerate, planRecurringFutureUpdate, recurringOccurrenceId, seriesFromExpense, seriesTemplateFromExpense } from "@shared/recurring-expenses";
import { currentPeriod } from "@shared/periods";
import type { Category, MarketingCostLine, MarketingCostRecord, UserProfile } from "@shared/types";
import { database } from "@/lib/firebase";
import { slugify } from "@/lib/utils";
import { currentProfile, importWrittenCount, newId, recomputePeriod, requireAssignedWriter } from "@/services/api";

export { importWrittenCount, newId };

function rows<T extends { id: string }>(snap: { docs: { id: string; data: () => unknown }[] }): T[] {
  return snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<T, "id">) }) as T);
}

async function readFiltered<T extends { id: string }>(name: string, constraints: QueryConstraint[]): Promise<T[]> {
  const snap = await getDocs(query(collection(database(), name), ...constraints));
  return rows<T>(snap);
}

function permissionDenied(): never {
  throw new Error("You don't have permission to do that.");
}

function ownsProducts(profile: UserProfile | null, productIds: string[]): boolean {
  if (!profile) return false;
  if (profile.role === "admin" || profile.role === "hr_finance") return true;
  return profile.role === "product_head" && productIds.length > 0 && productIds.every((productId) => profile.productIds.includes(productId));
}

async function readMonth<T extends { id: string }>(name: string, currency: string, period: string, extra?: QueryConstraint): Promise<T[]> {
  const constraints: QueryConstraint[] = [where("currency", "==", currency), where("financialPeriod", "==", period)];
  if (extra) constraints.push(extra);
  return readFiltered<T>(name, constraints);
}

function asMarketing(record: MarketingCostRecord): MarketingCostRecord {
  return {
    ...record,
    channel: normalizeMarketingChannel(record.channel),
    campaignName: record.campaignName || record.name || "",
  };
}

export async function listMarketingCategories(): Promise<Category[]> {
  const items = await readFiltered<Category>("marketing_categories", []);
  if (items.length > 0) return items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const profile = await currentProfile();
  const defaults = defaultMarketingCategories();
  if (profile?.role === "admin") {
    const batch = writeBatch(database());
    for (const category of defaults) {
      batch.set(doc(database(), "marketing_categories", category.id), {
        name: category.name,
        slug: category.slug,
        sortOrder: category.sortOrder,
        active: true,
        createdAt: new Date().toISOString(),
      });
    }
    await batch.commit().catch(() => undefined);
    const seeded = await readFiltered<Category>("marketing_categories", []);
    if (seeded.length > 0) return seeded.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }
  return defaults;
}

export async function saveMarketingCategory(input: { id?: string; name: string; sortOrder: number; active: boolean }): Promise<void> {
  const profile = await currentProfile();
  if (!profile || profile.role !== "admin") permissionDenied();
  const id = input.id ?? doc(collection(database(), "marketing_categories")).id;
  const existing = input.id ? await getDoc(doc(database(), "marketing_categories", id)) : null;
  await setDoc(doc(database(), "marketing_categories", id), {
    name: input.name.trim(),
    slug: slugify(input.name),
    sortOrder: input.sortOrder,
    active: input.active,
    createdAt: existing?.exists() ? String(existing.data().createdAt) : new Date().toISOString(),
  });
}

async function loadOwnedParents(ids: string[], profile: UserProfile): Promise<MarketingCostRecord[]> {
  const loaded = await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const snap = await getDoc(doc(database(), "marketing_costs", id));
      if (!snap.exists()) return null;
      const record = asMarketing({ id: snap.id, ...(snap.data() as Omit<MarketingCostRecord, "id">) });
      return ownsProducts(profile, record.productIds ?? []) ? record : null;
    } catch {
      return null;
    }
  }));
  return loaded.filter((item) => item != null) as MarketingCostRecord[];
}

export async function listMarketingCosts(currency: string, period: string): Promise<MarketingCostRecord[]> {
  const profile = await currentProfile();
  if (!profile) return [];
  if (profile.role === "product_head") {
    const lines = await listMarketingCostLines(currency, period, profile.productIds);
    return loadOwnedParents(lines.map((line) => line.marketingCostId || line.expenseId), profile);
  }
  if (profile.role !== "admin" && profile.role !== "hr_finance") return [];
  const items = await readMonth<MarketingCostRecord>("marketing_costs", currency, period);
  return items.map(asMarketing);
}

const marketingLineReads = new Map<string, Promise<MarketingCostLine[]>>();

export async function listMarketingCostLines(currency: string, period: string, productIds: string[]): Promise<MarketingCostLine[]> {
  const profile = await currentProfile();
  if (!profile) return [];
  const ids = [...new Set(productIds)].sort();
  if (profile.role !== "admin" && profile.role !== "hr_finance" && ids.some((productId) => !profile.productIds.includes(productId))) {
    permissionDenied();
  }
  const key = `${profile.id}|${currency}|${period}|${ids.join(",")}`;
  const cached = marketingLineReads.get(key);
  if (cached) return cached;
  const pending = Promise.all(
    ids.map((productId) => readMonth<MarketingCostLine>("marketing_cost_lines", currency, period, where("productId", "==", productId))),
  ).then((groups) => groups.flat().map((line) => ({
    ...line,
    marketingCostId: line.marketingCostId || line.expenseId,
    totalAmountMinor: line.amountMinor,
    channel: normalizeMarketingChannel(line.channel),
    campaignName: line.campaignName ?? "",
  }))).finally(() => {
    setTimeout(() => marketingLineReads.delete(key), 15_000);
  });
  marketingLineReads.set(key, pending);
  return pending;
}

type MarketingWrite = Omit<MarketingCostRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds"> & { previousLineIds?: string[] };

function marketingPayload(input: MarketingWrite, actor: string, now: string): Omit<MarketingCostRecord, "id"> {
  const lineIds = input.allocations.map((slice) => `${input.id}_${slice.productId}`);
  const costType = normalizeCostType(input.costType);
  const payload: Omit<MarketingCostRecord, "id"> = {
    name: input.name.trim(),
    categoryId: input.categoryId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    transactionDate: input.transactionDate,
    financialPeriod: input.financialPeriod,
    vendor: input.vendor.trim(),
    productId: input.expenseType === "direct" ? input.allocations[0]?.productId ?? null : null,
    productIds: input.allocations.map((slice) => slice.productId),
    description: input.description.trim(),
    expenseType: input.expenseType === "company" ? "company" : input.expenseType === "shared" ? "shared" : "direct",
    allocationMethod: input.allocationMethod,
    allocations: input.allocations,
    allocationTotalMinor: input.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
    lineIds,
    notes: input.notes.trim(),
    illustrative: input.illustrative,
    createdBy: input.createdBy || actor,
    createdAt: input.createdAt || now,
    updatedAt: now,
    status: input.status,
    costType,
    recurringSourceId: input.recurringSourceId ?? "",
    monthOverride: input.monthOverride === true,
    channel: normalizeMarketingChannel(input.channel),
    campaignName: (input.campaignName || input.name).trim(),
  };
  if (costType === "recurring") {
    payload.recurrenceStartMonth = input.recurrenceStartMonth || input.financialPeriod;
    payload.recurrenceEndDate = input.recurrenceEndDate ?? "";
    payload.recurrenceStatus = normalizeRecurrenceStatus(input.recurrenceStatus, costType) || "active";
    payload.recurrenceResumeMonth = input.recurrenceResumeMonth ?? "";
  }
  if (input.series) payload.series = input.series;
  return payload;
}

function marketingLines(input: MarketingWrite, payload: Omit<MarketingCostRecord, "id">): { id: string; data: Omit<MarketingCostLine, "id"> }[] {
  return input.allocations.map((slice) => ({
    id: `${input.id}_${slice.productId}`,
    data: {
      expenseId: input.id,
      marketingCostId: input.id,
      productId: slice.productId,
      categoryId: input.categoryId,
      name: payload.name,
      amountMinor: slice.amountMinor,
      totalAmountMinor: slice.amountMinor,
      currency: input.currency,
      transactionDate: input.transactionDate,
      financialPeriod: input.financialPeriod,
      vendor: payload.vendor,
      description: payload.description,
      illustrative: input.illustrative,
      status: input.status,
      costType: payload.costType,
      channel: payload.channel,
      campaignName: payload.campaignName,
    },
  }));
}

function withMarketingOccurrence(next: MarketingCostRecord, source: MarketingCostRecord): MarketingCostRecord {
  return { ...next, channel: source.channel, campaignName: source.campaignName };
}

async function voidMarketingLine(batch: ReturnType<typeof writeBatch>, lineId: string): Promise<void> {
  const snap = await getDoc(doc(database(), "marketing_cost_lines", lineId));
  if (!snap.exists()) return;
  const amountMinor = snap.data().amountMinor;
  batch.update(doc(database(), "marketing_cost_lines", lineId), {
    status: "void",
    totalAmountMinor: typeof amountMinor === "number" ? amountMinor : snap.data().totalAmountMinor,
  });
}

async function writeMarketingDocument(record: MarketingCostRecord, previousLineIds: string[], actor: string, now: string): Promise<void> {
  const payload = marketingPayload(record, actor, now);
  const lines = marketingLines(record, payload);
  const batch = writeBatch(database());
  batch.set(doc(database(), "marketing_costs", record.id), payload);
  for (const oldId of previousLineIds) {
    if (!lines.some((line) => line.id === oldId)) await voidMarketingLine(batch, oldId);
  }
  for (const line of lines) batch.set(doc(database(), "marketing_cost_lines", line.id), line.data);
  await batch.commit();
}

async function voidMarketingDocument(record: MarketingCostRecord, now: string): Promise<void> {
  const batch = writeBatch(database());
  batch.update(doc(database(), "marketing_costs", record.id), { status: "void", updatedAt: now });
  for (const lineId of record.lineIds ?? []) await voidMarketingLine(batch, lineId);
  await batch.commit();
}

async function readMarketingIfPresent(id: string): Promise<MarketingCostRecord | null> {
  try {
    const snap = await getDoc(doc(database(), "marketing_costs", id));
    if (!snap.exists()) return null;
    return asMarketing({ id: snap.id, ...(snap.data() as Omit<MarketingCostRecord, "id">) });
  } catch {
    return null;
  }
}

async function loadSeriesOccurrences(source: MarketingCostRecord): Promise<MarketingCostRecord[]> {
  const snap = await getDocs(query(collection(database(), "marketing_costs"), where("recurringSourceId", "==", source.id)));
  return snap.docs
    .map((item) => asMarketing({ id: item.id, ...(item.data() as Omit<MarketingCostRecord, "id">) }))
    .filter((item) => isSeriesOccurrence(item, source.id));
}

function payloadStatusActive(status: MarketingCostRecord["recurrenceStatus"]): boolean {
  return normalizeRecurrenceStatus(status, "recurring") === "active";
}

async function applyRecurringFuture(sourceId: string, edited: MarketingCostRecord, actor: string, now: string): Promise<string[]> {
  const sourceSnap = await getDoc(doc(database(), "marketing_costs", sourceId));
  if (!sourceSnap.exists()) return [];
  const source = asMarketing({ id: sourceSnap.id, ...(sourceSnap.data() as Omit<MarketingCostRecord, "id">) });
  const through = edited.financialPeriod > currentPeriod() ? edited.financialPeriod : currentPeriod();
  const related = await loadSeriesOccurrences(source);
  const plan = planRecurringFutureUpdate(source, edited, related, through, actor, now);
  const sourceUpdate: Record<string, unknown> = {
    series: plan.template,
    recurrenceEndDate: plan.nextSource.recurrenceEndDate ?? "",
    recurrenceStatus: plan.nextSource.recurrenceStatus || "active",
    recurrenceResumeMonth: plan.nextSource.recurrenceResumeMonth ?? "",
    recurrenceStartMonth: plan.nextSource.recurrenceStartMonth || source.financialPeriod,
    updatedAt: now,
  };
  if (plan.updateSourceRecord) sourceUpdate.monthOverride = false;
  if (plan.updateSourceRecord && edited.id !== sourceId) {
    sourceUpdate.name = edited.name;
    sourceUpdate.categoryId = edited.categoryId;
    sourceUpdate.amountMinor = edited.amountMinor;
    sourceUpdate.currency = edited.currency;
    sourceUpdate.vendor = edited.vendor;
    sourceUpdate.description = edited.description;
    sourceUpdate.notes = edited.notes;
    sourceUpdate.expenseType = edited.expenseType;
    sourceUpdate.allocationMethod = edited.allocationMethod;
    sourceUpdate.allocations = edited.allocations;
    sourceUpdate.productId = edited.productId;
    sourceUpdate.productIds = edited.productIds;
    sourceUpdate.allocationTotalMinor = edited.allocationTotalMinor;
    sourceUpdate.lineIds = edited.allocations.map((slice) => `${sourceId}_${slice.productId}`);
    sourceUpdate.transactionDate = edited.transactionDate;
    sourceUpdate.channel = edited.channel;
    sourceUpdate.campaignName = edited.campaignName;
  }
  await updateDoc(doc(database(), "marketing_costs", sourceId), sourceUpdate);
  if (plan.updateSourceRecord && edited.id !== sourceId) {
    await writeMarketingDocument({
      ...source,
      ...edited,
      id: sourceId,
      financialPeriod: source.financialPeriod,
      transactionDate: edited.transactionDate,
      createdAt: source.createdAt,
      createdBy: source.createdBy,
      recurringSourceId: source.recurringSourceId ?? "",
      series: plan.template,
      monthOverride: false,
      lineIds: edited.allocations.map((slice) => `${sourceId}_${slice.productId}`),
      productIds: edited.allocations.map((slice) => slice.productId),
      allocationTotalMinor: edited.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
      updatedAt: now,
    }, source.lineIds ?? [], actor, now);
  }
  const touched = new Set<string>();
  const previousById = new Map(related.map((item) => [item.id, item]));
  for (const next of plan.occurrenceWrites) {
    const previous = previousById.get(next.id);
    await writeMarketingDocument(withMarketingOccurrence({ ...next, channel: edited.channel, campaignName: edited.campaignName }, edited), previous?.lineIds ?? [], actor, now);
    if (previous) touched.add(`${previous.currency}|${previous.financialPeriod}`);
    touched.add(`${next.currency}|${next.financialPeriod}`);
  }
  for (const item of plan.occurrenceVoids) {
    await voidMarketingDocument(asMarketing(item as MarketingCostRecord), now);
    touched.add(`${item.currency}|${item.financialPeriod}`);
  }
  const latestSource = { ...plan.nextSource, id: sourceId, series: plan.template, channel: edited.channel, campaignName: edited.campaignName };
  for (const period of plan.createPeriods) {
    const existing = related.find((item) => item.financialPeriod === period && item.status === "posted")
      ?? await readMarketingIfPresent(recurringOccurrenceId(sourceId, period));
    if (existing?.status === "posted" || existing?.monthOverride === true) continue;
    const built = existing
      ? occurrenceFromSeries(latestSource, existing, existing.createdBy || actor, now)
      : buildRecurringOccurrence(latestSource, period, actor, now);
    const next = withMarketingOccurrence(built as MarketingCostRecord, latestSource);
    await writeMarketingDocument(next, existing?.lineIds ?? [], actor, now);
    touched.add(`${next.currency}|${period}`);
  }
  if (plan.updateSourceRecord) {
    touched.add(`${source.currency}|${source.financialPeriod}`);
    touched.add(`${edited.currency}|${source.financialPeriod}`);
  }
  return [...touched];
}

async function recurringSources(currency: string, period: string, profile: UserProfile): Promise<MarketingCostRecord[]> {
  if (profile.role === "admin" || profile.role === "hr_finance") {
    const snap = await getDocs(query(collection(database(), "marketing_costs"), where("currency", "==", currency), where("costType", "==", "recurring")));
    const current = snap.docs.map((item) => asMarketing({ id: item.id, ...(item.data() as Omit<MarketingCostRecord, "id">) }));
    const sources = current.filter((item) => isRecurringSource(item));
    const missing = [...new Set(current.map((item) => item.recurringSourceId).filter((id): id is string => !!id && !sources.some((source) => source.id === id)))];
    const loaded = await Promise.all(missing.map((id) => readMarketingIfPresent(id)));
    return [...sources, ...loaded.filter((item): item is MarketingCostRecord => item != null && isRecurringSource(item))];
  }
  const lines = await listMarketingCostLines(currency, period, profile.productIds);
  const parents = await loadOwnedParents(lines.map((line) => line.marketingCostId || line.expenseId), profile);
  const sources = parents.filter((item) => isRecurringSource(item));
  const missing = [...new Set(parents.map((item) => item.recurringSourceId).filter((id): id is string => !!id && id !== "" && !sources.some((source) => source.id === id)))];
  const loaded = await Promise.all(missing.map((id) => readMarketingIfPresent(id)));
  return [...sources, ...loaded.filter((item): item is MarketingCostRecord => item != null && isRecurringSource(item))];
}

export async function ensureRecurringMarketingCosts(currency: string, period: string): Promise<number> {
  const profile = await currentProfile();
  if (!profile || (profile.role !== "admin" && profile.role !== "hr_finance" && profile.role !== "product_head")) return 0;
  if (profile.role === "product_head" && profile.productIds.length === 0) return 0;
  const through = period > currentPeriod() ? period : currentPeriod();
  const sources = await recurringSources(currency, through, profile).catch(() => []);
  const now = new Date().toISOString();
  let created = 0;
  const seen = new Set<string>();
  for (const source of sources) {
    if (!isRecurringSource(source) || seen.has(source.id)) continue;
    if (profile.role === "product_head" && !source.productIds.every((productId) => profile.productIds.includes(productId))) continue;
    seen.add(source.id);
    const related = await loadSeriesOccurrences(source);
    for (const target of periodsToGenerate(source, through)) {
      const posted = related.find((item) => item.financialPeriod === target && item.status === "posted");
      if (posted) continue;
      const id = recurringOccurrenceId(source.id, target);
      const existing = related.find((item) => item.id === id) ?? await readMarketingIfPresent(id);
      if (existing?.status === "posted" || existing?.monthOverride) continue;
      const built = existing
        ? occurrenceFromSeries(source, existing, existing.createdBy || profile.id, now)
        : buildRecurringOccurrence(source, target, profile.id, now);
      const next = withMarketingOccurrence(built as MarketingCostRecord, source);
      await requireAssignedWriter(next.productIds ?? source.productIds ?? []);
      await writeMarketingDocument(next, existing?.lineIds ?? [], profile.id, now);
      created += 1;
    }
  }
  return created;
}

export async function saveMarketingCost(input: MarketingWrite & { applyScope?: "month" | "future" | "copy" }, actor: string): Promise<void> {
  await requireAssignedWriter(input.allocations.map((slice) => slice.productId));
  const now = new Date().toISOString();
  const applyScope = input.applyScope ?? "month";
  const costType = normalizeCostType(input.costType);
  const monthOverride = costType === "recurring" && applyScope === "month";
  const draft: MarketingWrite = { ...input, monthOverride: monthOverride || input.monthOverride === true };
  const existingSnap = await getDoc(doc(database(), "marketing_costs", input.id));
  const existing = existingSnap.exists() ? asMarketing({ id: existingSnap.id, ...(existingSnap.data() as Omit<MarketingCostRecord, "id">) }) : null;
  if (existing) await requireAssignedWriter(existing.productIds ?? []);
  const previousCurrency = existing?.currency ?? input.currency;
  const previousPeriod = existing?.financialPeriod ?? input.financialPeriod;
  if (costType === "recurring" && applyScope === "future") {
    draft.series = seriesTemplateFromExpense({ ...draft, transactionDate: draft.transactionDate });
    draft.monthOverride = false;
  }
  if (costType === "recurring" && applyScope === "month" && existing) {
    if (!existing.recurringSourceId || existing.recurringSourceId === input.id) {
      draft.recurrenceStatus = normalizeRecurrenceStatus(existing.recurrenceStatus, "recurring") || "active";
      draft.series = existing.series ?? seriesTemplateFromExpense(existing);
    } else if (existing.series) {
      draft.series = existing.series;
    }
  }
  const sourceId = (costType === "recurring" ? (draft.recurringSourceId || draft.id) : "") || "";
  let previousStatus = "";
  let previousResumeMonth = draft.recurrenceResumeMonth ?? "";
  if (sourceId) {
    const sourceSnap = sourceId === input.id && existing ? existingSnap : await getDoc(doc(database(), "marketing_costs", sourceId));
    previousStatus = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceStatus ?? "") : "";
    previousResumeMonth = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceResumeMonth ?? previousResumeMonth) : previousResumeMonth;
  }
  draft.recurrenceResumeMonth = previousResumeMonth;
  if (costType === "recurring" && applyScope === "future" && payloadStatusActive(draft.recurrenceStatus) && (previousStatus === "stopped" || previousStatus === "paused")) {
    draft.recurrenceResumeMonth = draft.financialPeriod;
    draft.monthOverride = false;
  }
  const payload = marketingPayload(draft, actor, now);
  await writeMarketingDocument({ id: input.id, ...payload }, input.previousLineIds ?? existing?.lineIds ?? [], actor, now);
  const touched = new Set<string>([`${previousCurrency}|${previousPeriod}`, `${payload.currency}|${payload.financialPeriod}`]);
  if (costType === "recurring" && applyScope === "future" && sourceId) {
    const futureTouched = await applyRecurringFuture(sourceId, { id: input.id, ...payload }, actor, now);
    for (const key of futureTouched) touched.add(key);
    if (payload.recurrenceStatus === "active") {
      await ensureRecurringMarketingCosts(payload.series?.currency ?? payload.currency, payload.financialPeriod);
    }
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
}

export async function setMarketingRecurrenceStatus(record: MarketingCostRecord, status: "active" | "paused" | "stopped", actor: string): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const sourceId = record.recurringSourceId || record.id;
  const now = new Date().toISOString();
  const sourceSnap = await getDoc(doc(database(), "marketing_costs", sourceId));
  const previousStatus = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceStatus ?? "") : "";
  const source = sourceSnap.exists() ? asMarketing({ id: sourceSnap.id, ...(sourceSnap.data() as Omit<MarketingCostRecord, "id">) }) : record;
  const update: Record<string, unknown> = { recurrenceStatus: status, updatedAt: now };
  if (status === "active" && (previousStatus === "stopped" || previousStatus === "paused")) {
    update.recurrenceResumeMonth = record.financialPeriod;
  }
  await updateDoc(doc(database(), "marketing_costs", sourceId), update);
  if (status === "active") await ensureRecurringMarketingCosts(source.series?.currency ?? source.currency ?? record.currency, record.financialPeriod);
  void actor;
}

export async function voidMarketingCost(record: MarketingCostRecord): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const batch = writeBatch(database());
  const updatedAt = new Date().toISOString();
  batch.update(doc(database(), "marketing_costs", record.id), { status: "void", updatedAt });
  for (const lineId of record.lineIds) await voidMarketingLine(batch, lineId);
  await batch.commit();
  await recomputePeriod(record.currency, record.financialPeriod);
}

function importWriteError(error: unknown, written: number): Error {
  const wrapped = error instanceof Error ? error : new Error("Import failed.");
  return Object.assign(wrapped, { written });
}

export async function importMarketingCostRecords(records: Omit<MarketingCostRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds">[], actor: string): Promise<number> {
  for (const record of records) await requireAssignedWriter(record.allocations.map((slice) => slice.productId));
  const now = new Date().toISOString();
  let written = 0;
  let pendingRecords = 0;
  let batch = writeBatch(database());
  let writes = 0;
  const flush = async () => {
    if (writes === 0) return;
    await batch.commit();
    written += pendingRecords;
    pendingRecords = 0;
    batch = writeBatch(database());
    writes = 0;
  };
  try {
    for (const input of records) {
      const lineIds = input.allocations.map((slice) => `${input.id}_${slice.productId}`);
      const payload = {
        name: input.name.trim(),
        categoryId: input.categoryId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        transactionDate: input.transactionDate,
        financialPeriod: input.financialPeriod,
        vendor: input.vendor.trim(),
        productId: input.expenseType === "direct" ? input.allocations[0]?.productId ?? null : null,
        productIds: input.allocations.map((slice) => slice.productId),
        description: input.description.trim(),
        expenseType: input.expenseType === "company" ? "company" as const : input.expenseType === "shared" ? "shared" as const : "direct" as const,
        allocationMethod: input.allocationMethod,
        allocations: input.allocations,
        allocationTotalMinor: input.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
        lineIds,
        notes: input.notes.trim(),
        illustrative: input.illustrative,
        createdBy: input.createdBy || actor,
        createdAt: input.createdAt || now,
        updatedAt: now,
        status: input.status,
        costType: normalizeCostType(input.costType),
        recurringSourceId: input.recurringSourceId ?? "",
        monthOverride: false,
        channel: normalizeMarketingChannel(input.channel),
        campaignName: (input.campaignName || input.name).trim(),
        ...(normalizeCostType(input.costType) === "recurring" ? {
          recurrenceStartMonth: input.recurrenceStartMonth || input.financialPeriod,
          recurrenceEndDate: input.recurrenceEndDate ?? "",
          recurrenceStatus: "active" as const,
          series: seriesFromExpense({ ...input, id: input.id, allocationTotalMinor: 0, productIds: [], lineIds: [], updatedAt: now } as MarketingCostRecord),
        } : {}),
      };
      if (writes + 1 + input.allocations.length > 400) await flush();
      batch.set(doc(database(), "marketing_costs", input.id), payload);
      writes += 1;
      pendingRecords += 1;
      for (const slice of input.allocations) {
        batch.set(doc(database(), "marketing_cost_lines", `${input.id}_${slice.productId}`), {
          expenseId: input.id,
          marketingCostId: input.id,
          productId: slice.productId,
          categoryId: input.categoryId,
          name: payload.name,
          amountMinor: slice.amountMinor,
          totalAmountMinor: slice.amountMinor,
          currency: input.currency,
          transactionDate: input.transactionDate,
          financialPeriod: input.financialPeriod,
          vendor: payload.vendor,
          description: payload.description,
          illustrative: input.illustrative,
          status: input.status,
          costType: payload.costType,
          channel: payload.channel,
          campaignName: payload.campaignName,
        });
        writes += 1;
      }
    }
    await flush();
    const periods = [...new Set(records.map((record) => `${record.currency}|${record.financialPeriod}`))];
    for (const key of periods) {
      const [currency, period] = key.split("|");
      await recomputePeriod(currency, period);
    }
    return written;
  } catch (error) {
    throw importWriteError(error, written);
  }
}

export async function listMarketingCostsForPeriods(currency: string, periods: string[]): Promise<MarketingCostRecord[]> {
  const groups = await Promise.all(periods.map((period) => listMarketingCosts(currency, period)));
  return groups.flat();
}
