import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from "firebase/firestore";
import { defaultAiCategories, aiCostTypeFromBilling, normalizeAiBillingPeriod, normalizeAiBillingType } from "@shared/ai-costs";
import { buildRecurringOccurrence, isRecurringSource, isSeriesOccurrence, normalizeRecurrenceStatus, occurrenceFromSeries, periodsToGenerate, planRecurringFutureUpdate, recurringOccurrenceId, seriesTemplateFromExpense } from "@shared/recurring-expenses";
import { currentPeriod } from "@shared/periods";
import type { Category, AiCostLine, AiCostRecord, UserProfile } from "@shared/types";
import { database } from "@/lib/firebase";
import { assertAllocationSlices } from "@shared/finance";
import { currentProfile, newId, recomputePeriod, requireAssignedWriter, requireSelectableCategory, saveCategory } from "@/services/api";

export { newId };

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

function asAi(record: AiCostRecord): AiCostRecord {
  const billingType = normalizeAiBillingType(record.billingType);
  return {
    ...record,
    provider: typeof record.provider === "string" ? record.provider : "",
    platformName: record.platformName || record.name || "",
    billingType,
    billingPeriod: normalizeAiBillingPeriod(record.billingPeriod, billingType),
    costType: aiCostTypeFromBilling(billingType),
  };
}

export async function listAiCategories(): Promise<Category[]> {
  const items = await readFiltered<Category>("ai_categories", []);
  if (items.length > 0) return items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const profile = await currentProfile();
  const defaults = defaultAiCategories();
  if (profile?.role === "admin") {
    const batch = writeBatch(database());
    for (const category of defaults) {
      batch.set(doc(database(), "ai_categories", category.id), {
        name: category.name,
        slug: category.slug,
        sortOrder: category.sortOrder,
        active: true,
        createdAt: new Date().toISOString(),
      });
    }
    await batch.commit().catch(() => undefined);
    const seeded = await readFiltered<Category>("ai_categories", []);
    if (seeded.length > 0) return seeded.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }
  return defaults;
}

export async function saveAiCategory(input: { id?: string; name: string; sortOrder: number; active: boolean }): Promise<void> {
  await saveCategory("ai_categories", input);
}

async function loadOwnedParents(ids: string[], profile: UserProfile): Promise<AiCostRecord[]> {
  const loaded = await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const snap = await getDoc(doc(database(), "ai_costs", id));
      if (!snap.exists()) return null;
      const record = asAi({ id: snap.id, ...(snap.data() as Omit<AiCostRecord, "id">) });
      return ownsProducts(profile, record.productIds ?? []) ? record : null;
    } catch {
      return null;
    }
  }));
  return loaded.filter((item) => item != null) as AiCostRecord[];
}

export async function listAiCosts(currency: string, period: string): Promise<AiCostRecord[]> {
  await ensureRecurringAiCosts(currency, period).catch(() => 0);
  const profile = await currentProfile();
  if (!profile) return [];
  if (profile.role === "product_head") {
    const lines = await listAiCostLines(currency, period, profile.productIds);
    return loadOwnedParents(lines.map((line) => line.aiCostId || line.expenseId), profile);
  }
  if (profile.role !== "admin" && profile.role !== "hr_finance") return [];
  const items = await readMonth<AiCostRecord>("ai_costs", currency, period);
  return items.map(asAi);
}

const aiLineReads = new Map<string, Promise<AiCostLine[]>>();

export async function listAiCostLines(currency: string, period: string, productIds: string[]): Promise<AiCostLine[]> {
  const profile = await currentProfile();
  if (!profile) return [];
  const ids = [...new Set(productIds)].sort();
  if (profile.role !== "admin" && profile.role !== "hr_finance" && ids.some((productId) => !profile.productIds.includes(productId))) {
    permissionDenied();
  }
  const key = `${profile.id}|${currency}|${period}|${ids.join(",")}`;
  const cached = aiLineReads.get(key);
  if (cached) return cached;
  const pending = Promise.all(
    ids.map((productId) => readMonth<AiCostLine>("ai_cost_lines", currency, period, where("productId", "==", productId))),
  ).then((groups) => groups.flat().map((line) => ({
    ...line,
    aiCostId: line.aiCostId || line.expenseId,
    totalAmountMinor: line.amountMinor,
    provider: typeof line.provider === "string" ? line.provider : "",
    platformName: line.platformName ?? "",
    billingType: normalizeAiBillingType(line.billingType),
    billingPeriod: normalizeAiBillingPeriod(line.billingPeriod, normalizeAiBillingType(line.billingType)),
    costType: aiCostTypeFromBilling(normalizeAiBillingType(line.billingType)),
  }))).finally(() => {
    setTimeout(() => aiLineReads.delete(key), 15_000);
  });
  aiLineReads.set(key, pending);
  return pending;
}

type AiWrite = Omit<AiCostRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds" | "provider"> & { provider?: string; previousLineIds?: string[] };

function aiPayload(input: AiWrite, actor: string, now: string): Omit<AiCostRecord, "id"> {
  const lineIds = input.allocations.map((slice) => `${input.id}_${slice.productId}`);
  const billingType = normalizeAiBillingType(input.billingType);
  const costType = aiCostTypeFromBilling(billingType);
  const platformName = (input.platformName || input.name).trim();
  const payload: Omit<AiCostRecord, "id"> = {
    name: platformName,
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
    provider: typeof input.provider === "string" ? input.provider.trim().slice(0, 80) : "",
    platformName,
    billingType,
    billingPeriod: normalizeAiBillingPeriod(input.billingPeriod, billingType),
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

function aiLines(input: AiWrite, payload: Omit<AiCostRecord, "id">): { id: string; data: Omit<AiCostLine, "id"> }[] {
  return input.allocations.map((slice) => ({
    id: `${input.id}_${slice.productId}`,
    data: {
      expenseId: input.id,
      aiCostId: input.id,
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
      provider: payload.provider,
      platformName: payload.platformName,
      billingType: payload.billingType,
      billingPeriod: payload.billingPeriod,
    },
  }));
}

function withAiOccurrence(next: AiCostRecord, source: AiCostRecord): AiCostRecord {
  return { ...next, provider: source.provider, platformName: source.platformName, billingType: source.billingType, billingPeriod: source.billingPeriod, costType: source.costType };
}

async function voidAiLine(batch: ReturnType<typeof writeBatch>, lineId: string): Promise<void> {
  const snap = await getDoc(doc(database(), "ai_cost_lines", lineId));
  if (!snap.exists()) return;
  const amountMinor = snap.data().amountMinor;
  batch.update(doc(database(), "ai_cost_lines", lineId), {
    status: "void",
    totalAmountMinor: typeof amountMinor === "number" ? amountMinor : snap.data().totalAmountMinor,
  });
}

async function writeAiDocument(record: AiCostRecord, previousLineIds: string[], actor: string, now: string): Promise<void> {
  const payload = aiPayload(record, actor, now);
  const lines = aiLines(record, payload);
  const batch = writeBatch(database());
  batch.set(doc(database(), "ai_costs", record.id), payload);
  for (const oldId of previousLineIds) {
    if (!lines.some((line) => line.id === oldId)) await voidAiLine(batch, oldId);
  }
  for (const line of lines) batch.set(doc(database(), "ai_cost_lines", line.id), line.data);
  await batch.commit();
}

async function voidAiDocument(record: AiCostRecord, now: string): Promise<void> {
  const batch = writeBatch(database());
  batch.update(doc(database(), "ai_costs", record.id), { status: "void", updatedAt: now });
  for (const lineId of record.lineIds ?? []) await voidAiLine(batch, lineId);
  await batch.commit();
}

async function readAiIfPresent(id: string): Promise<AiCostRecord | null> {
  try {
    const snap = await getDoc(doc(database(), "ai_costs", id));
    if (!snap.exists()) return null;
    return asAi({ id: snap.id, ...(snap.data() as Omit<AiCostRecord, "id">) });
  } catch {
    return null;
  }
}

async function loadSeriesOccurrences(source: AiCostRecord): Promise<AiCostRecord[]> {
  const snap = await getDocs(query(collection(database(), "ai_costs"), where("recurringSourceId", "==", source.id)));
  return snap.docs
    .map((item) => asAi({ id: item.id, ...(item.data() as Omit<AiCostRecord, "id">) }))
    .filter((item) => isSeriesOccurrence(item, source.id));
}

function payloadStatusActive(status: AiCostRecord["recurrenceStatus"]): boolean {
  return normalizeRecurrenceStatus(status, "recurring") === "active";
}

async function applyRecurringFuture(sourceId: string, edited: AiCostRecord, actor: string, now: string): Promise<string[]> {
  const sourceSnap = await getDoc(doc(database(), "ai_costs", sourceId));
  if (!sourceSnap.exists()) return [];
  const source = asAi({ id: sourceSnap.id, ...(sourceSnap.data() as Omit<AiCostRecord, "id">) });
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
    sourceUpdate.provider = edited.provider;
    sourceUpdate.platformName = edited.platformName;
    sourceUpdate.billingType = edited.billingType;
    sourceUpdate.billingPeriod = edited.billingPeriod;
    sourceUpdate.costType = edited.costType;
  }
  await updateDoc(doc(database(), "ai_costs", sourceId), sourceUpdate);
  if (plan.updateSourceRecord && edited.id !== sourceId) {
    await writeAiDocument({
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
    await writeAiDocument(withAiOccurrence({ ...next, provider: edited.provider, platformName: edited.platformName, billingType: edited.billingType, billingPeriod: edited.billingPeriod }, edited), previous?.lineIds ?? [], actor, now);
    if (previous) touched.add(`${previous.currency}|${previous.financialPeriod}`);
    touched.add(`${next.currency}|${next.financialPeriod}`);
  }
  for (const item of plan.occurrenceVoids) {
    await voidAiDocument(asAi(item as AiCostRecord), now);
    touched.add(`${item.currency}|${item.financialPeriod}`);
  }
  const latestSource = { ...plan.nextSource, id: sourceId, series: plan.template, provider: edited.provider, platformName: edited.platformName, billingType: edited.billingType, billingPeriod: edited.billingPeriod, costType: edited.costType };
  for (const period of plan.createPeriods) {
    const existing = related.find((item) => item.financialPeriod === period && item.status === "posted")
      ?? await readAiIfPresent(recurringOccurrenceId(sourceId, period));
    if (existing?.status === "posted" || existing?.monthOverride === true) continue;
    const built = existing
      ? occurrenceFromSeries(latestSource, existing, existing.createdBy || actor, now)
      : buildRecurringOccurrence(latestSource, period, actor, now);
    const next = withAiOccurrence(built as AiCostRecord, latestSource);
    await writeAiDocument(next, existing?.lineIds ?? [], actor, now);
    touched.add(`${next.currency}|${period}`);
  }
  if (plan.updateSourceRecord) {
    touched.add(`${source.currency}|${source.financialPeriod}`);
    touched.add(`${edited.currency}|${source.financialPeriod}`);
  }
  return [...touched];
}

async function recurringSources(currency: string, period: string, profile: UserProfile): Promise<AiCostRecord[]> {
  if (profile.role === "admin" || profile.role === "hr_finance") {
    const snap = await getDocs(query(collection(database(), "ai_costs"), where("currency", "==", currency), where("costType", "==", "recurring")));
    const current = snap.docs.map((item) => asAi({ id: item.id, ...(item.data() as Omit<AiCostRecord, "id">) }));
    const sources = current.filter((item) => isRecurringSource(item));
    const missing = [...new Set(current.map((item) => item.recurringSourceId).filter((id): id is string => !!id && !sources.some((source) => source.id === id)))];
    const loaded = await Promise.all(missing.map((id) => readAiIfPresent(id)));
    return [...sources, ...loaded.filter((item): item is AiCostRecord => item != null && isRecurringSource(item))];
  }
  const lines = await listAiCostLines(currency, period, profile.productIds);
  const parents = await loadOwnedParents(lines.map((line) => line.aiCostId || line.expenseId), profile);
  const sources = parents.filter((item) => isRecurringSource(item));
  const missing = [...new Set(parents.map((item) => item.recurringSourceId).filter((id): id is string => !!id && id !== "" && !sources.some((source) => source.id === id)))];
  const loaded = await Promise.all(missing.map((id) => readAiIfPresent(id)));
  return [...sources, ...loaded.filter((item): item is AiCostRecord => item != null && isRecurringSource(item))];
}

export async function ensureRecurringAiCosts(currency: string, period: string): Promise<number> {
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
      const existing = related.find((item) => item.id === id) ?? await readAiIfPresent(id);
      if (existing?.status === "posted" || existing?.monthOverride) continue;
      const built = existing
        ? occurrenceFromSeries(source, existing, existing.createdBy || profile.id, now)
        : buildRecurringOccurrence(source, target, profile.id, now);
      const next = withAiOccurrence(built as AiCostRecord, source);
      await requireAssignedWriter(next.productIds ?? source.productIds ?? []);
      await writeAiDocument(next, existing?.lineIds ?? [], profile.id, now);
      created += 1;
    }
  }
  return created;
}

export async function saveAiCost(input: AiWrite & { applyScope?: "month" | "future" | "copy" }, actor: string): Promise<void> {
  assertAllocationSlices(input.amountMinor, input.allocations, input.expenseType === "company");
  await requireAssignedWriter(input.allocations.map((slice) => slice.productId));
  const now = new Date().toISOString();
  const applyScope = input.applyScope ?? "month";
  const costType = aiCostTypeFromBilling(normalizeAiBillingType(input.billingType));
  const monthOverride = costType === "recurring" && applyScope === "month";
  const existingSnap = await getDoc(doc(database(), "ai_costs", input.id));
  const existing = existingSnap.exists() ? asAi({ id: existingSnap.id, ...(existingSnap.data() as Omit<AiCostRecord, "id">) }) : null;
  if (existing) await requireAssignedWriter(existing.productIds ?? []);
  const storedProvider = existingSnap.exists() && typeof existingSnap.data()?.provider === "string" ? String(existingSnap.data()?.provider) : "";
  const draft: AiWrite = { ...input, provider: existing ? storedProvider : (typeof input.provider === "string" ? input.provider : ""), costType, monthOverride: monthOverride || input.monthOverride === true };
  await requireSelectableCategory("ai_categories", input.categoryId, existing?.categoryId);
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
    const sourceSnap = sourceId === input.id && existing ? existingSnap : await getDoc(doc(database(), "ai_costs", sourceId));
    previousStatus = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceStatus ?? "") : "";
    previousResumeMonth = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceResumeMonth ?? previousResumeMonth) : previousResumeMonth;
  }
  draft.recurrenceResumeMonth = previousResumeMonth;
  if (costType === "recurring" && applyScope === "future" && payloadStatusActive(draft.recurrenceStatus) && (previousStatus === "stopped" || previousStatus === "paused")) {
    draft.recurrenceResumeMonth = draft.financialPeriod;
    draft.monthOverride = false;
  }
  const payload = aiPayload(draft, actor, now);
  await writeAiDocument({ id: input.id, ...payload }, input.previousLineIds ?? existing?.lineIds ?? [], actor, now);
  const touched = new Set<string>([`${previousCurrency}|${previousPeriod}`, `${payload.currency}|${payload.financialPeriod}`]);
  if (costType === "recurring" && applyScope === "future" && sourceId) {
    const futureTouched = await applyRecurringFuture(sourceId, { id: input.id, ...payload }, actor, now);
    for (const key of futureTouched) touched.add(key);
    if (payload.recurrenceStatus === "active") {
      await ensureRecurringAiCosts(payload.series?.currency ?? payload.currency, payload.financialPeriod);
    }
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
}

export async function setAiRecurrenceStatus(record: AiCostRecord, status: "active" | "paused" | "stopped", actor: string): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const sourceId = record.recurringSourceId || record.id;
  const now = new Date().toISOString();
  const sourceSnap = await getDoc(doc(database(), "ai_costs", sourceId));
  const previousStatus = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceStatus ?? "") : "";
  const source = sourceSnap.exists() ? asAi({ id: sourceSnap.id, ...(sourceSnap.data() as Omit<AiCostRecord, "id">) }) : record;
  const update: Record<string, unknown> = { recurrenceStatus: status, updatedAt: now };
  if (status === "active" && (previousStatus === "stopped" || previousStatus === "paused")) {
    update.recurrenceResumeMonth = record.financialPeriod;
  }
  await updateDoc(doc(database(), "ai_costs", sourceId), update);
  if (status === "active") await ensureRecurringAiCosts(source.series?.currency ?? source.currency ?? record.currency, record.financialPeriod);
  void actor;
}

export async function voidAiCost(record: AiCostRecord): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const batch = writeBatch(database());
  const updatedAt = new Date().toISOString();
  batch.update(doc(database(), "ai_costs", record.id), { status: "void", updatedAt });
  for (const lineId of record.lineIds) await voidAiLine(batch, lineId);
  await batch.commit();
  await recomputePeriod(record.currency, record.financialPeriod);
}

export async function listAiCostsForPeriods(currency: string, periods: string[]): Promise<AiCostRecord[]> {
  const groups = await Promise.all(periods.map((period) => listAiCosts(currency, period)));
  return groups.flat();
}
