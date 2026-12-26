import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from "firebase/firestore";
import { commonEmployeeGroupName, commonEmployeeTeamId, compareEmployeeCostNames } from "@shared/employee-costs";
import { buildRecurringOccurrence, isRecurringSource, isSeriesOccurrence, normalizeCostType, normalizeRecurrenceStatus, occurrenceFromSeries, periodsToGenerate, planRecurringFutureUpdate, recurringOccurrenceId, seriesFromExpense, seriesTemplateFromExpense } from "@shared/recurring-expenses";
import { assertAllocationSlices, prepareAllocation, summaryDocId } from "@shared/finance";
import { CURRENCIES, normalizeRole, type AccountStatus, type AppSettings, type Category, type CommonEmployeeCost, type Employee, type EmployeeAllocation, type EmployeeCostLine, type ExpenseLine, type ExpenseRecord, type FinancialSummary, type InfrastructureCost, type InfrastructureLine, type ManagedUser, type Product, type ProductFigures, type RevenueRecord, type Role, type UserProfile } from "@shared/types";
import { companyAccessForRole, managedUserDocId, statusFromDisabled } from "@shared/user-management";
import { FunctionsError, httpsCallable } from "firebase/functions";
import { auth, database, functions } from "@/lib/firebase";
import { carriedRecordId, carriedTransactionDate, infrastructureToCarry } from "@shared/open-month";
import { FIRST_REPORTING_PERIOD, currentPeriod, latestReportingPeriod, previousPeriod, shiftPeriod } from "@shared/periods";
import { canAccessInfrastructureCosts, canViewInfrastructureProduct, canViewProductEmployeeShares, canWriteAssignedFinancials } from "@/lib/permissions";
import { sortProductsByCode } from "@/lib/product-sort";
import { slugify } from "@/lib/utils";
import { CATEGORY_IN_USE_MESSAGE, CATEGORY_IN_USE_REASON, categoryNameTaken, categorySelectable, type CategoryKind } from "@shared/categories";
import { defaultInfrastructureCategories, infrastructureCategoriesToSeed } from "@shared/infrastructure-categories";
import { DEFAULT_SIDEBAR_ORDER, isCompleteSidebarOrder, sanitizeSidebarOrder, type SidebarModuleId } from "@shared/sidebar-order";

export interface AccessScope {
  company: boolean;
  productIds: string[];
}

function rows<T extends { id: string }>(snap: { docs: { id: string; data: () => unknown }[] }): T[] {
  return snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<T, "id">) }) as T);
}

async function readFiltered<T extends { id: string }>(name: string, constraints: QueryConstraint[]): Promise<T[]> {
  const snap = await getDocs(query(collection(database(), name), ...constraints));
  return rows<T>(snap);
}

export async function listProducts(): Promise<Product[]> {
  const profile = await currentProfile();
  if (!profile) return [];
  if (profile.role === "admin" || profile.role === "hr_finance") {
    const items = await readFiltered<Product>("products", []);
    return sortProductsByCode(items);
  }
  const items = await Promise.all(profile.productIds.map(async (productId) => {
    const snap = await getDoc(doc(database(), "products", productId));
    return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Product, "id">) }) : null;
  }));
  return sortProductsByCode(items.filter((item): item is Product => item != null));
}

export async function saveProduct(input: Omit<Product, "createdAt" | "updatedAt"> & { createdAt?: string }, actor: string): Promise<void> {
  await requireAdminProfile();
  const products = await listProducts();
  const duplicate = products.find((product) => product.code.toLowerCase() === input.code.toLowerCase() && product.id !== input.id);
  if (duplicate) throw new Error("A product with this code already exists.");
  const now = new Date().toISOString();
  await setDoc(doc(database(), "products", input.id), {
    name: input.name.trim(),
    code: input.code.trim().toUpperCase(),
    description: input.description.trim(),
    status: input.status,
    logoUrl: input.logoUrl.trim(),
    manager: input.manager.trim(),
    launchDate: input.launchDate,
    website: input.website.trim(),
    archived: input.archived,
    illustrative: input.illustrative,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
    createdBy: input.createdBy || actor,
  });
}

export async function setProductArchived(product: Product, archived: boolean): Promise<void> {
  await requireAdminProfile();
  await updateDoc(doc(database(), "products", product.id), { archived, updatedAt: new Date().toISOString() });
}

export async function listCategories(kind: CategoryKind): Promise<Category[]> {
  const items = await readFiltered<Category>(kind, []);
  return items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export async function listInfrastructureCategories(): Promise<Category[]> {
  const items = await listCategories("infrastructure_categories");
  if (items.length > 0) return items;
  const profile = await currentProfile();
  const defaults = defaultInfrastructureCategories();
  if (profile?.role === "admin") {
    const batch = writeBatch(database());
    for (const category of infrastructureCategoriesToSeed(items)) {
      batch.set(doc(database(), "infrastructure_categories", category.id), {
        name: category.name,
        slug: category.slug,
        sortOrder: category.sortOrder,
        active: true,
        createdAt: new Date().toISOString(),
      });
    }
    await batch.commit().catch(() => undefined);
    const seeded = await listCategories("infrastructure_categories");
    if (seeded.length > 0) return seeded;
  }
  return defaults;
}

export async function saveCategory(
  kind: CategoryKind,
  input: { id?: string; name: string; sortOrder: number; active: boolean },
): Promise<void> {
  await requireAdminProfile();
  const name = input.name.trim();
  if (!name) throw new Error("Enter a category name.");
  const categories = await listCategories(kind);
  if (categoryNameTaken(categories, name, input.id)) throw new Error("A category with this name already exists.");
  const id = input.id ?? doc(collection(database(), kind)).id;
  const existing = input.id ? await getDoc(doc(database(), kind, id)) : null;
  await setDoc(doc(database(), kind, id), {
    name,
    slug: slugify(name),
    sortOrder: input.sortOrder,
    active: input.active,
    createdAt: existing?.exists() ? String(existing.data().createdAt) : new Date().toISOString(),
  });
}

export class CategoryInUseError extends Error {
  readonly reason = CATEGORY_IN_USE_REASON;
  constructor() {
    super(CATEGORY_IN_USE_MESSAGE);
    this.name = "CategoryInUseError";
  }
}

export function isCategoryInUseError(error: unknown): boolean {
  if (error instanceof CategoryInUseError) return true;
  if (error instanceof FunctionsError && error.details && typeof error.details === "object" && "reason" in error.details) {
    return (error.details as { reason?: unknown }).reason === CATEGORY_IN_USE_REASON;
  }
  return error instanceof Error && error.message.includes(CATEGORY_IN_USE_MESSAGE);
}

export async function deleteCategory(kind: CategoryKind, id: string): Promise<void> {
  await requireAdminProfile();
  try {
    await httpsCallable(callableFunctions(), "deleteCategory")({ kind, id });
  } catch (error) {
    if (isCategoryInUseError(error)) throw new CategoryInUseError();
    throw error;
  }
}

export async function requireSelectableCategory(
  kind: CategoryKind,
  categoryId: string,
  previousCategoryId?: string,
): Promise<void> {
  const snap = await getDoc(doc(database(), kind, categoryId));
  const category = snap.exists() ? { id: snap.id, active: snap.data().active === true } : undefined;
  if (!categorySelectable(category, categoryId, previousCategoryId)) {
    throw new Error(category && !category.active ? "This category is disabled and cannot be used for new transactions." : "Choose a valid category.");
  }
}

async function requireSelectableInfrastructureCategory(categoryId: string, previousCategoryId?: string): Promise<void> {
  if (previousCategoryId && categoryId === previousCategoryId) return;
  await requireSelectableCategory("infrastructure_categories", categoryId, previousCategoryId);
}

export async function getSettings(): Promise<AppSettings> {
  const snap = await getDoc(doc(database(), "settings", "app"));
  if (!snap.exists()) {
    return { companyName: "TargetBay", defaultCurrency: "USD", financialYearStartMonth: 1, sampleData: false, closedThroughPeriod: "" };
  }
  return snap.data() as AppSettings;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await requireAdminProfile();
  await setDoc(doc(database(), "settings", "app"), {
    companyName: settings.companyName,
    defaultCurrency: settings.defaultCurrency,
    financialYearStartMonth: settings.financialYearStartMonth,
    sampleData: settings.sampleData,
    closedThroughPeriod: settings.closedThroughPeriod ?? "",
  });
}

export async function getSidebarOrder(): Promise<SidebarModuleId[]> {
  const profile = await currentProfile();
  if (!profile) return [...DEFAULT_SIDEBAR_ORDER];
  const snap = await getDoc(doc(database(), "settings", "sidebar"));
  if (!snap.exists()) return [...DEFAULT_SIDEBAR_ORDER];
  return sanitizeSidebarOrder(snap.data().moduleIds);
}

export function subscribeSidebarOrder(onChange: () => void): () => void {
  return onSnapshot(
    doc(database(), "settings", "sidebar"),
    () => onChange(),
    () => onChange(),
  );
}

export async function saveSidebarOrder(moduleIds: string[]): Promise<void> {
  const profile = await requireAdminProfile();
  if (!isCompleteSidebarOrder(moduleIds)) {
    throw new Error("Sidebar order must include each approved module exactly once.");
  }
  await setDoc(doc(database(), "settings", "sidebar"), {
    moduleIds,
    updatedAt: new Date().toISOString(),
    updatedBy: profile.id,
  });
}

export async function resetSidebarOrder(): Promise<void> {
  await requireAdminProfile();
  await deleteDoc(doc(database(), "settings", "sidebar"));
}

export async function listUsers(): Promise<UserProfile[]> {
  const items = await readFiltered<UserProfile>("users", []);
  return items.map((user) => ({ ...user, role: normalizeRole(user.role) })).sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function callableFunctions() {
  if (!functions) throw new Error("Firebase is not configured. Copy .env.example and set the project keys.");
  return functions;
}

export async function listManagedUsers(): Promise<ManagedUser[]> {
  await requireAdminProfile();
  try {
    const result = await httpsCallable<unknown, { users: ManagedUser[] }>(callableFunctions(), "listManagedUsers")();
    return (result.data.users ?? []).map((user) => ({ ...user, role: normalizeRole(user.role) }));
  } catch (error) {
    const users = await listUsers();
    if (users.length === 0) throw error;
    return users.map((user) => ({
      id: managedUserDocId(user.email),
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      productIds: user.productIds,
      status: statusFromDisabled(user.disabled),
      uid: user.id,
      lastLoginAt: user.lastLoginAt ?? null,
      companyAccess: companyAccessForRole(user.role),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      createdBy: "system",
    }));
  }
}

export async function createManagedUser(input: {
  displayName: string;
  email: string;
  role: Role;
  productIds: string[];
  status: AccountStatus;
}): Promise<void> {
  await requireAdminProfile();
  await httpsCallable(callableFunctions(), "createManagedUser")(input);
}

export async function updateManagedUser(input: {
  id: string;
  displayName: string;
  role: Role;
  productIds: string[];
  status: AccountStatus;
}): Promise<void> {
  await requireAdminProfile();
  await httpsCallable(callableFunctions(), "updateManagedUser")(input);
}

export async function setManagedUserStatus(id: string, status: AccountStatus): Promise<void> {
  await requireAdminProfile();
  await httpsCallable(callableFunctions(), "setManagedUserStatus")({ id, status });
}

export async function deleteManagedUser(id: string): Promise<void> {
  await requireAdminProfile();
  await httpsCallable(callableFunctions(), "deleteManagedUser")({ id });
}

export async function currentProfile(): Promise<UserProfile | null> {
  const uid = auth?.currentUser?.uid;
  if (!uid || auth?.currentUser?.emailVerified !== true) return null;
  const snap = await getDoc(doc(database(), "users", uid));
  if (!snap.exists()) return null;
  const data = snap.data() as Omit<UserProfile, "id">;
  if (data.disabled === true || data.status === "inactive") return null;
  return { id: snap.id, ...data, role: normalizeRole(data.role) };
}

function permissionDenied(): never {
  throw new Error("You don't have permission to do that.");
}

async function requireOperationsProfile(): Promise<UserProfile> {
  const profile = await currentProfile();
  if (!profile || (profile.role !== "admin" && profile.role !== "hr_finance")) permissionDenied();
  return profile;
}

async function requireInfrastructureReader(): Promise<UserProfile> {
  const profile = await currentProfile();
  if (!profile || !canAccessInfrastructureCosts(profile.role)) permissionDenied();
  return profile;
}

async function requireAdminProfile(): Promise<UserProfile> {
  const profile = await currentProfile();
  if (!profile || profile.role !== "admin") permissionDenied();
  return profile;
}

function ownsProducts(profile: UserProfile | null, productIds: string[]): boolean {
  if (!profile) return false;
  if (profile.role === "admin" || profile.role === "hr_finance") return true;
  return profile.role === "product_head" && productIds.length > 0 && productIds.every((productId) => profile.productIds.includes(productId));
}

export async function requireAssignedWriter(productIds: string[]): Promise<UserProfile> {
  const profile = await currentProfile();
  if (!profile || !canWriteAssignedFinancials(profile)) permissionDenied();
  if (profile.role === "admin" || profile.role === "hr_finance") return profile;
  if (!ownsProducts(profile, productIds)) permissionDenied();
  return profile;
}

async function readMonth<T extends { id: string }>(name: string, currency: string, period: string, extra?: QueryConstraint): Promise<T[]> {
  const constraints: QueryConstraint[] = [where("currency", "==", currency), where("financialPeriod", "==", period)];
  if (extra) constraints.push(extra);
  return readFiltered<T>(name, constraints);
}

export async function listRevenue(currency: string, period: string, scope: AccessScope): Promise<RevenueRecord[]> {
  const profile = await currentProfile();
  if (!profile) return [];
  if (scope.company) {
    if (profile.role !== "admin" && profile.role !== "hr_finance") permissionDenied();
    return readMonth<RevenueRecord>("revenue", currency, period);
  }
  if (profile.role !== "admin" && profile.role !== "hr_finance" && scope.productIds.some((productId) => !profile.productIds.includes(productId))) {
    permissionDenied();
  }
  const groups = await Promise.all(
    scope.productIds.map((productId) => readMonth<RevenueRecord>("revenue", currency, period, where("productId", "==", productId))),
  );
  return groups.flat();
}

export async function saveRevenue(input: Omit<RevenueRecord, "updatedAt">, actor: string): Promise<void> {
  await requireAssignedWriter([input.productId]);
  const existing = await getDoc(doc(database(), "revenue", input.id));
  await requireSelectableCategory("revenue_categories", input.categoryId, existing.exists() ? String(existing.data().categoryId ?? "") : undefined);
  const now = new Date().toISOString();
  await setDoc(doc(database(), "revenue", input.id), {
    productId: input.productId,
    categoryId: input.categoryId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    transactionDate: input.transactionDate,
    financialPeriod: input.financialPeriod,
    description: input.description.trim(),
    referenceNumber: input.referenceNumber.trim(),
    illustrative: input.illustrative,
    createdBy: input.createdBy || actor,
    createdAt: input.createdAt || now,
    updatedAt: now,
    status: input.status,
  });
  await recomputePeriod(input.currency, input.financialPeriod);
}

export async function voidRevenue(record: RevenueRecord): Promise<void> {
  await requireAssignedWriter([record.productId]);
  await updateDoc(doc(database(), "revenue", record.id), { status: "void", updatedAt: new Date().toISOString() });
  await recomputePeriod(record.currency, record.financialPeriod);
}

export function importWrittenCount(error: unknown): number {
  return typeof error === "object" && error !== null && "written" in error && typeof error.written === "number" ? error.written : 0;
}

function importWriteError(error: unknown, written: number): Error {
  const wrapped = error instanceof Error ? error : new Error("Import failed.");
  return Object.assign(wrapped, { written });
}

export async function importRevenueRecords(records: Omit<RevenueRecord, "updatedAt">[], actor: string): Promise<number> {
  if (records.length === 0) return 0;
  await requireAssignedWriter([...new Set(records.map((record) => record.productId))]);
  for (const categoryId of new Set(records.map((record) => record.categoryId))) {
    await requireSelectableCategory("revenue_categories", categoryId);
  }
  const now = new Date().toISOString();
  let written = 0;
  try {
    for (let index = 0; index < records.length; index += 400) {
      const chunk = records.slice(index, index + 400);
      const batch = writeBatch(database());
      for (const input of chunk) {
        batch.set(doc(database(), "revenue", input.id), {
          productId: input.productId,
          categoryId: input.categoryId,
          amountMinor: input.amountMinor,
          currency: input.currency,
          transactionDate: input.transactionDate,
          financialPeriod: input.financialPeriod,
          description: input.description.trim(),
          referenceNumber: input.referenceNumber.trim(),
          illustrative: input.illustrative,
          createdBy: input.createdBy || actor,
          createdAt: input.createdAt || now,
          updatedAt: now,
          status: input.status,
        });
      }
      await batch.commit();
      written += chunk.length;
    }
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

async function loadOwnedParents<T extends { id: string; productIds?: string[] }>(collectionName: string, ids: string[], profile: UserProfile): Promise<T[]> {
  const loaded = await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const snap = await getDoc(doc(database(), collectionName, id));
      if (!snap.exists()) return null;
      const record = { id: snap.id, ...(snap.data() as Omit<T, "id">) } as T;
      return ownsProducts(profile, record.productIds ?? []) ? record : null;
    } catch {
      return null;
    }
  }));
  return loaded.filter((item) => item != null) as T[];
}

export async function listExpenses(currency: string, period: string): Promise<ExpenseRecord[]> {
  await ensureRecurringExpenses(currency, period).catch(() => 0);
  const profile = await currentProfile();
  if (profile?.role === "product_head") {
    const lines = await listExpenseLines(currency, period, profile.productIds);
    return loadOwnedParents<ExpenseRecord>("expenses", lines.map((line) => line.expenseId), profile);
  }
  return readMonth<ExpenseRecord>("expenses", currency, period);
}

const expenseLineReads = new Map<string, Promise<ExpenseLine[]>>();

export async function listExpenseLines(currency: string, period: string, productIds: string[]): Promise<ExpenseLine[]> {
  await ensureRecurringExpenses(currency, period).catch(() => 0);
  const ids = [...new Set(productIds)].sort();
  const key = `${currency}|${period}|${ids.join(",")}`;
  const cached = expenseLineReads.get(key);
  if (cached) return cached;
  const pending = Promise.all(
    ids.map((productId) => readMonth<ExpenseLine>("expense_lines", currency, period, where("productId", "==", productId))),
  ).then((groups) => groups.flat()).finally(() => {
    setTimeout(() => expenseLineReads.delete(key), 15_000);
  });
  expenseLineReads.set(key, pending);
  return pending;
}

type ExpenseWrite = Omit<ExpenseRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds"> & { previousLineIds?: string[] };

function expensePayload(input: ExpenseWrite, actor: string, now: string): Omit<ExpenseRecord, "id"> {
  const lineIds = input.allocations.map((slice) => `${input.id}_${slice.productId}`);
  const costType = normalizeCostType(input.costType);
  const payload: Omit<ExpenseRecord, "id"> = {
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
    expenseType: input.expenseType,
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

function expenseLines(input: ExpenseWrite, payload: Omit<ExpenseRecord, "id">): { id: string; data: Omit<ExpenseLine, "id"> }[] {
  return input.allocations.map((slice) => ({
    id: `${input.id}_${slice.productId}`,
    data: {
      expenseId: input.id,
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
    },
  }));
}

async function writeExpenseAudit(_expenseId: string, _action: string, _actor: string, _scope: string, _financialPeriod: string, _productIds: string[]): Promise<void> {
  return;
}

export async function saveExpense(input: ExpenseWrite, actor: string): Promise<void> {
  assertAllocationSlices(input.amountMinor, input.allocations, input.expenseType === "company");
  await requireAssignedWriter(input.allocations.map((slice) => slice.productId));
  const now = new Date().toISOString();
  const costType = normalizeCostType(input.costType);
  const applyScope = costType === "recurring" ? "future" : "month";
  const draft: ExpenseWrite = { ...input, monthOverride: false };
  const existingSnap = await getDoc(doc(database(), "expenses", input.id));
  const existing = existingSnap.exists() ? ({ id: existingSnap.id, ...(existingSnap.data() as Omit<ExpenseRecord, "id">) }) : null;
  await requireSelectableCategory("expense_categories", input.categoryId, existing?.categoryId);
  const previousCurrency = existing?.currency ?? input.currency;
  const previousPeriod = existing?.financialPeriod ?? input.financialPeriod;
  const previousCostType = existing ? normalizeCostType(existing.costType) : costType;
  if (costType === "recurring") {
    draft.series = seriesTemplateFromExpense({ ...draft, transactionDate: draft.transactionDate });
    draft.recurringSourceId = existing?.recurringSourceId || draft.recurringSourceId || "";
  }
  const sourceId = (costType === "recurring" || previousCostType === "recurring" ? (draft.recurringSourceId || existing?.recurringSourceId || draft.id) : "") || "";
  let previousStatus = "";
  let previousResumeMonth = draft.recurrenceResumeMonth ?? "";
  if (sourceId) {
    const sourceSnap = sourceId === input.id && existing ? existingSnap : await getDoc(doc(database(), "expenses", sourceId));
    previousStatus = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceStatus ?? "") : "";
    previousResumeMonth = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceResumeMonth ?? previousResumeMonth) : previousResumeMonth;
  }
  draft.recurrenceResumeMonth = previousResumeMonth;
  if (costType === "recurring" && payloadStatusActive(draft.recurrenceStatus) && (previousStatus === "stopped" || previousStatus === "paused")) {
    draft.recurrenceResumeMonth = draft.financialPeriod;
  }
  const payload = expensePayload(draft, actor, now);
  await writeExpenseDocument({ id: input.id, ...payload }, input.previousLineIds ?? existing?.lineIds ?? [], actor, now);
  await writeExpenseAudit(input.id, input.createdAt ? "update" : "create", actor, applyScope, payload.financialPeriod, payload.productIds);
  const touched = new Set<string>([`${previousCurrency}|${previousPeriod}`, `${payload.currency}|${payload.financialPeriod}`]);
  if (previousCostType === "recurring" && costType === "one_time" && sourceId) {
    const stopped = await stopRecurringFrom(sourceId, payload.financialPeriod, now);
    for (const key of stopped) touched.add(key);
  }
  if (costType === "recurring" && sourceId) {
    const futureTouched = await applyRecurringFuture(sourceId, { id: input.id, ...payload }, actor, now);
    for (const key of futureTouched) touched.add(key);
    if (payload.recurrenceStatus === "active") {
      if (previousStatus === "stopped" || previousStatus === "paused") {
        await writeExpenseAudit(sourceId, "reactivated", actor, "future", payload.financialPeriod, payload.productIds);
      }
      recurringEnsure.clear();
      await ensureRecurringExpenses(payload.series?.currency ?? payload.currency, payload.financialPeriod);
    }
  }
  recurringEnsure.clear();
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
}

function payloadStatusActive(status: ExpenseRecord["recurrenceStatus"]): boolean {
  return normalizeRecurrenceStatus(status, "recurring") === "active";
}

async function writeExpenseDocument(record: ExpenseRecord, previousLineIds: string[], actor: string, now: string): Promise<void> {
  const payload = expensePayload(record, actor, now);
  const lines = expenseLines(record, payload);
  const batch = writeBatch(database());
  batch.set(doc(database(), "expenses", record.id), payload);
  for (const oldId of previousLineIds) {
    if (!lines.some((line) => line.id === oldId)) batch.update(doc(database(), "expense_lines", oldId), { status: "void" });
  }
  for (const line of lines) batch.set(doc(database(), "expense_lines", line.id), line.data);
  await batch.commit();
}

async function voidExpenseDocument(record: ExpenseRecord, now: string): Promise<void> {
  const batch = writeBatch(database());
  batch.update(doc(database(), "expenses", record.id), { status: "void", updatedAt: now });
  for (const lineId of record.lineIds ?? []) batch.update(doc(database(), "expense_lines", lineId), { status: "void" });
  await batch.commit();
}

async function readExpenseIfPresent(id: string): Promise<ExpenseRecord | null> {
  try {
    const snap = await getDoc(doc(database(), "expenses", id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<ExpenseRecord, "id">) };
  } catch {
    return null;
  }
}

async function loadSeriesOccurrences(source: ExpenseRecord): Promise<ExpenseRecord[]> {
  const snap = await getDocs(query(collection(database(), "expenses"), where("recurringSourceId", "==", source.id)));
  return snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as Omit<ExpenseRecord, "id">) }))
    .filter((item) => isSeriesOccurrence(item, source.id));
}

async function applyRecurringFuture(sourceId: string, edited: ExpenseRecord, actor: string, now: string): Promise<string[]> {
  const sourceSnap = await getDoc(doc(database(), "expenses", sourceId));
  if (!sourceSnap.exists()) return [];
  const source = { id: sourceSnap.id, ...(sourceSnap.data() as Omit<ExpenseRecord, "id">) };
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
  }
  await updateDoc(doc(database(), "expenses", sourceId), sourceUpdate);
  if (plan.updateSourceRecord && edited.id !== sourceId) {
    await writeExpenseDocument({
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
    await writeExpenseDocument(next, previous?.lineIds ?? [], actor, now);
    if (previous) touched.add(`${previous.currency}|${previous.financialPeriod}`);
    touched.add(`${next.currency}|${next.financialPeriod}`);
  }
  for (const item of plan.occurrenceVoids) {
    await voidExpenseDocument(item, now);
    touched.add(`${item.currency}|${item.financialPeriod}`);
  }
  const latestSource = { ...plan.nextSource, id: sourceId, series: plan.template };
  for (const period of plan.createPeriods) {
    const existing = related.find((item) => item.financialPeriod === period && item.status === "posted")
      ?? await readExpenseIfPresent(recurringOccurrenceId(sourceId, period));
    if (existing?.status === "posted" || existing?.monthOverride === true) continue;
    const next = existing
      ? occurrenceFromSeries(latestSource, existing, existing.createdBy || actor, now)
      : buildRecurringOccurrence(latestSource, period, actor, now);
    await writeExpenseDocument(next, existing?.lineIds ?? [], actor, now);
    touched.add(`${next.currency}|${period}`);
  }
  if (plan.updateSourceRecord) {
    touched.add(`${source.currency}|${source.financialPeriod}`);
    touched.add(`${edited.currency}|${source.financialPeriod}`);
  }
  return [...touched];
}

const recurringEnsure = new Map<string, Promise<number>>();

async function loadRecurringRecords(currency: string, period: string, profile: UserProfile): Promise<ExpenseRecord[]> {
  if (profile.role === "admin" || profile.role === "hr_finance") {
    const snap = await getDocs(query(collection(database(), "expenses"), where("currency", "==", currency), where("costType", "==", "recurring")));
    return snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<ExpenseRecord, "id">) }));
  }
  const periods = [...new Set([period, currentPeriod()])];
  const groups = await Promise.all(periods.flatMap((item) => profile.productIds.map((productId) => readMonth<ExpenseLine>("expense_lines", currency, item, where("productId", "==", productId)))));
  const parents = await loadOwnedParents<ExpenseRecord>("expenses", groups.flat().map((line) => line.expenseId), profile);
  const sourceIds = [...new Set(parents.flatMap((item) => [isRecurringSource(item) ? item.id : "", item.recurringSourceId ?? ""]).filter(Boolean))];
  const loaded = await Promise.all(sourceIds.map((id) => readExpenseIfPresent(id)));
  return [...parents, ...loaded.filter((item): item is ExpenseRecord => item != null)];
}

async function stopRecurringFrom(sourceId: string, fromPeriod: string, now: string): Promise<string[]> {
  const source = await readExpenseIfPresent(sourceId);
  if (!source) return [];
  await updateDoc(doc(database(), "expenses", sourceId), { recurrenceStatus: "stopped", updatedAt: now });
  const related = await loadSeriesOccurrences(source);
  const touched = new Set<string>();
  for (const item of related) {
    if (item.financialPeriod <= fromPeriod || item.status !== "posted") continue;
    await voidExpenseDocument(item, now);
    touched.add(`${item.currency}|${item.financialPeriod}`);
  }
  return [...touched];
}

export async function ensureRecurringExpenses(currency: string, period: string): Promise<number> {
  const key = `${currency}|${period}`;
  const cached = recurringEnsure.get(key);
  if (cached) return cached;
  const pending = generateMissingRecurringExpenses(currency, period).finally(() => {
    setTimeout(() => recurringEnsure.delete(key), 15_000);
  });
  recurringEnsure.set(key, pending);
  return pending;
}

async function generateMissingRecurringExpenses(currency: string, period: string): Promise<number> {
  const profile = await currentProfile();
  if (!profile || (profile.role !== "admin" && profile.role !== "hr_finance" && profile.role !== "product_head")) return 0;
  const through = period > currentPeriod() ? period : currentPeriod();
  const records = await loadRecurringRecords(currency, through, profile).catch(() => []);
  const sources = records.filter((item) => isRecurringSource(item));
  const missing = [...new Set(records.map((item) => item.recurringSourceId).filter((id): id is string => !!id && !sources.some((source) => source.id === id)))];
  const loaded = await Promise.all(missing.map((id) => readExpenseIfPresent(id)));
  const allSources = [...sources, ...loaded.filter((item): item is ExpenseRecord => item != null && isRecurringSource(item))];
  const now = new Date().toISOString();
  let created = 0;
  const touched = new Set<string>();
  const seen = new Set<string>();
  for (const source of allSources) {
    if (!isRecurringSource(source) || seen.has(source.id)) continue;
    if (profile.role === "product_head" && !source.productIds.every((productId) => profile.productIds.includes(productId))) continue;
    seen.add(source.id);
    const related = records.filter((item) => isSeriesOccurrence(item, source.id));
    for (const target of periodsToGenerate(source, through)) {
      const posted = related.find((item) => item.financialPeriod === target && item.status === "posted");
      if (posted) continue;
      const id = recurringOccurrenceId(source.id, target);
      const existing = related.find((item) => item.id === id) ?? await readExpenseIfPresent(id);
      if (existing?.status === "posted" || existing?.monthOverride) continue;
      const next = existing
        ? occurrenceFromSeries(source, existing, existing.createdBy || profile.id, now)
        : buildRecurringOccurrence(source, target, profile.id, now);
      await writeExpenseDocument(next, existing?.lineIds ?? [], profile.id, now);
      created += 1;
      touched.add(`${next.currency}|${target}`);
    }
  }
  for (const item of touched) {
    const separator = item.indexOf("|");
    await recomputePeriod(item.slice(0, separator), item.slice(separator + 1));
  }
  return created;
}

export async function setRecurrenceStatus(record: ExpenseRecord, status: "active" | "paused" | "stopped", actor: string): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const sourceId = record.recurringSourceId || record.id;
  const now = new Date().toISOString();
  const sourceSnap = await getDoc(doc(database(), "expenses", sourceId));
  const previousStatus = sourceSnap.exists() ? String(sourceSnap.data()?.recurrenceStatus ?? "") : "";
  const source = sourceSnap.exists() ? ({ id: sourceSnap.id, ...(sourceSnap.data() as Omit<ExpenseRecord, "id">) }) : record;
  const update: Record<string, unknown> = { recurrenceStatus: status, updatedAt: now };
  if (status === "active" && (previousStatus === "stopped" || previousStatus === "paused")) {
    update.recurrenceResumeMonth = record.financialPeriod;
  }
  await updateDoc(doc(database(), "expenses", sourceId), update);
  await writeExpenseAudit(sourceId, status === "active" && (previousStatus === "stopped" || previousStatus === "paused") ? "reactivated" : status, actor, "series", record.financialPeriod, record.productIds);
  recurringEnsure.clear();
  if (status === "active") await ensureRecurringExpenses(source.series?.currency ?? source.currency ?? record.currency, record.financialPeriod);
}

export async function voidExpense(record: ExpenseRecord): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const batch = writeBatch(database());
  const updatedAt = new Date().toISOString();
  batch.update(doc(database(), "expenses", record.id), { status: "void", updatedAt });
  for (const lineId of record.lineIds) batch.update(doc(database(), "expense_lines", lineId), { status: "void" });
  await batch.commit();
  recurringEnsure.clear();
  await recomputePeriod(record.currency, record.financialPeriod);
}

export async function importExpenseRecords(records: Omit<ExpenseRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds">[], actor: string): Promise<number> {
  if (records.length === 0) return 0;
  await requireAssignedWriter([...new Set(records.flatMap((record) => record.allocations.map((slice) => slice.productId)))]);
  for (const categoryId of new Set(records.map((record) => record.categoryId))) {
    await requireSelectableCategory("expense_categories", categoryId);
  }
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
        expenseType: input.expenseType,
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
        ...(normalizeCostType(input.costType) === "recurring" ? {
          recurrenceStartMonth: input.recurrenceStartMonth || input.financialPeriod,
          recurrenceEndDate: input.recurrenceEndDate ?? "",
          recurrenceStatus: "active" as const,
          series: seriesFromExpense({ ...input, id: input.id, allocationTotalMinor: 0, productIds: [], lineIds: [], updatedAt: now } as ExpenseRecord),
        } : {}),
      };
      if (writes + 1 + input.allocations.length > 400) await flush();
      batch.set(doc(database(), "expenses", input.id), payload);
      writes += 1;
      pendingRecords += 1;
      for (const slice of input.allocations) {
        batch.set(doc(database(), "expense_lines", `${input.id}_${slice.productId}`), {
          expenseId: input.id,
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
        });
        writes += 1;
      }
    }
    await flush();
    const periods = [...new Set(records.map((record) => `${record.currency}|${record.financialPeriod}`))];
    recurringEnsure.clear();
    for (const key of periods) {
      const [currency, period] = key.split("|");
      await ensureRecurringExpenses(currency, period);
      await recomputePeriod(currency, period);
    }
    return written;
  } catch (error) {
    throw importWriteError(error, written);
  }
}

export async function listInfrastructure(currency: string, period: string): Promise<InfrastructureCost[]> {
  const profile = await currentProfile();
  if (!profile) permissionDenied();
  if (profile.role === "admin" || profile.role === "hr_finance") {
    return readMonth<InfrastructureCost>("infrastructure_costs", currency, period);
  }
  if (profile.role === "product_head") {
    const lines = await listInfrastructureLines(currency, period, profile.productIds);
    return loadOwnedParents<InfrastructureCost>("infrastructure_costs", lines.map((line) => line.infrastructureId), profile);
  }
  permissionDenied();
}

export async function listInfrastructureLines(currency: string, period: string, productIds: string[]): Promise<InfrastructureLine[]> {
  const profile = await requireInfrastructureReader();
  if (productIds.length === 0) return [];
  if (productIds.some((productId) => !canViewInfrastructureProduct(profile, productId))) permissionDenied();
  const groups = await Promise.all(
    productIds.map((productId) => readMonth<InfrastructureLine>("infrastructure_lines", currency, period, where("productId", "==", productId))),
  );
  return groups.flat().filter((line) => productIds.includes(line.productId));
}

export async function saveInfrastructure(
  input: Omit<InfrastructureCost, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds"> & { previousLineIds?: string[] },
  actor: string,
  recompute = true,
): Promise<void> {
  assertAllocationSlices(input.amountMinor, input.allocations);
  await requireAssignedWriter(input.allocations.map((slice) => slice.productId));
  const existing = await getDoc(doc(database(), "infrastructure_costs", input.id));
  await requireSelectableInfrastructureCategory(input.infraCategory, existing.exists() ? String(existing.data().infraCategory ?? "") : undefined);
  const now = new Date().toISOString();
  const lineIds = input.allocations.map((slice) => `${input.id}_${slice.productId}`);
  const payload = {
    name: input.name.trim(),
    infraCategory: input.infraCategory,
    amountMinor: input.amountMinor,
    currency: input.currency,
    transactionDate: input.transactionDate,
    financialPeriod: input.financialPeriod,
    vendor: input.vendor.trim(),
    description: input.description.trim(),
    allocationMethod: input.allocationMethod,
    allocations: input.allocations,
    allocationTotalMinor: input.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
    productIds: input.allocations.map((slice) => slice.productId),
    lineIds,
    notes: input.notes.trim(),
    illustrative: input.illustrative,
    createdBy: input.createdBy || actor,
    createdAt: input.createdAt || now,
    updatedAt: now,
    status: input.status,
  };
  const batch = writeBatch(database());
  batch.set(doc(database(), "infrastructure_costs", input.id), payload);
  for (const oldId of input.previousLineIds ?? []) {
    if (!lineIds.includes(oldId)) batch.update(doc(database(), "infrastructure_lines", oldId), { status: "void" });
  }
  for (const slice of input.allocations) {
    const line: Omit<InfrastructureLine, "id"> = {
      infrastructureId: input.id,
      productId: slice.productId,
      infraCategory: input.infraCategory,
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
    };
    batch.set(doc(database(), "infrastructure_lines", `${input.id}_${slice.productId}`), line);
  }
  await batch.commit();
  if (recompute) await recomputePeriod(input.currency, input.financialPeriod);
}

export async function voidInfrastructure(record: InfrastructureCost): Promise<void> {
  await requireAssignedWriter(record.productIds ?? []);
  const batch = writeBatch(database());
  batch.update(doc(database(), "infrastructure_costs", record.id), { status: "void", updatedAt: new Date().toISOString() });
  for (const lineId of record.lineIds) batch.update(doc(database(), "infrastructure_lines", lineId), { status: "void" });
  await batch.commit();
  await recomputePeriod(record.currency, record.financialPeriod);
}

export function commonEmployeeCostId(currency: string, period: string): string {
  return `${currency}_${period}`;
}

function normalizeCommonEmployeeCost(id: string, data: Omit<CommonEmployeeCost, "id">): CommonEmployeeCost {
  return {
    id,
    ...data,
    teamId: commonEmployeeTeamId({ id, teamId: data.teamId }),
    name: commonEmployeeGroupName(data.name),
  };
}

export async function listCommonEmployeeCosts(currency: string, period: string): Promise<CommonEmployeeCost[]> {
  await requireOperationsProfile();
  const items = await readFiltered<CommonEmployeeCost>("common_employee_costs", []);
  return items
    .filter((item) => item.currency === currency && item.financialPeriod === period)
    .map((item) => normalizeCommonEmployeeCost(item.id, item))
    .filter((item) => item.headcount > 0)
    .sort((a, b) => compareEmployeeCostNames(a.name, b.name) || a.id.localeCompare(b.id));
}

export async function getCommonEmployeeCost(currency: string, period: string): Promise<CommonEmployeeCost | null> {
  const items = await listCommonEmployeeCosts(currency, period);
  return items[0] ?? null;
}

export async function saveCommonEmployeeCost(input: Omit<CommonEmployeeCost, "updatedAt" | "allocationTotalMinor" | "productIds" | "unitCostMinor" | "teamId"> & { teamId?: string }, actor: string): Promise<void> {
  await requireOperationsProfile();
  if (!Number.isInteger(input.headcount) || input.headcount < 1) throw new Error("Enter the number of common employees.");
  if (input.monthlyCostMinor < 0) throw new Error("Employee cost cannot be negative.");
  const name = commonEmployeeGroupName(input.name);
  if ((input.name ?? "").trim().length < 2) throw new Error("Enter a group name.");
  const monthlyCostMinor = input.monthlyCostMinor;
  const allocations = prepareAllocation({
    amountMinor: monthlyCostMinor,
    method: "percentage",
    rows: input.allocations.map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
  });
  assertAllocationSlices(monthlyCostMinor, allocations);
  const now = new Date().toISOString();
  const requestedId = input.id.trim();
  const id = requestedId || newId("common_employee_costs");
  const existing = requestedId ? await getDoc(doc(database(), "common_employee_costs", requestedId)) : null;
  if (requestedId && existing?.exists()) {
    const current = existing.data() as { financialPeriod?: string; currency?: string; teamId?: string };
    if (current.financialPeriod !== input.financialPeriod || current.currency !== input.currency) {
      throw new Error("This Common team belongs to a different month or currency.");
    }
  }
  const teamId = commonEmployeeTeamId({ id, teamId: input.teamId || (existing?.exists() ? (existing.data() as { teamId?: string }).teamId : "") });
  await setDoc(doc(database(), "common_employee_costs", id), {
    teamId,
    financialPeriod: input.financialPeriod,
    currency: input.currency,
    name,
    headcount: input.headcount,
    unitCostMinor: monthlyCostMinor,
    monthlyCostMinor,
    allocations,
    allocationTotalMinor: allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
    productIds: [...new Set(allocations.map((slice) => slice.productId))],
    illustrative: input.illustrative,
    createdAt: existing?.exists() ? ((existing.data() as { createdAt?: string }).createdAt ?? input.createdAt ?? now) : (input.createdAt || now),
    updatedAt: now,
    createdBy: existing?.exists() ? ((existing.data() as { createdBy?: string }).createdBy ?? input.createdBy ?? actor) : (input.createdBy || actor),
  });
  await recomputePeriod(input.currency, input.financialPeriod);
}

export async function listEmployees(): Promise<Employee[]> {
  await requireOperationsProfile();
  const items = await readFiltered<Employee>("employees", []);
  return items.sort((a, b) => compareEmployeeCostNames(a.name, b.name) || a.id.localeCompare(b.id));
}

export async function saveEmployee(input: Omit<Employee, "updatedAt">, actor: string): Promise<void> {
  await requireOperationsProfile();
  const now = new Date().toISOString();
  const employees = await listEmployees();
  const employeeCode = input.employeeCode.trim();
  if (employeeCode.length > 20) throw new Error("Employee ID must be 20 characters or fewer.");
  const duplicate = employeeCode
    ? employees.find((employee) => employee.employeeCode.toLowerCase() === employeeCode.toLowerCase() && employee.id !== input.id)
    : undefined;
  if (duplicate) throw new Error("An employee with this ID already exists.");
  const joiningDate = input.joiningDate.trim();
  if (joiningDate && !/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) throw new Error("Choose a joining date.");
  const saved: Employee = {
    id: input.id,
    employeeCode: input.employeeCode.trim().toUpperCase(),
    name: input.name.trim(),
    designation: input.designation.trim(),
    team: input.team.trim(),
    employmentStatus: input.employmentStatus,
    joiningDate,
    monthlyCostMinor: input.monthlyCostMinor,
    currency: input.currency,
    illustrative: input.illustrative,
    createdAt: input.createdAt || now,
    updatedAt: now,
    createdBy: input.createdBy || actor,
  };
  await setDoc(doc(database(), "employees", input.id), {
    employeeCode: saved.employeeCode,
    name: saved.name,
    designation: saved.designation,
    team: saved.team,
    employmentStatus: saved.employmentStatus,
    joiningDate: saved.joiningDate,
    monthlyCostMinor: saved.monthlyCostMinor,
    currency: saved.currency,
    productIds: input.productIds ?? [],
    illustrative: saved.illustrative,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
    createdBy: saved.createdBy,
  });
  await refreshEmployeeShareProfiles(saved);
  const periods = new Set<string>([currentPeriod()]);
  const allocations = await getDocs(query(collection(database(), "employee_allocations"), where("employeeId", "==", saved.id)));
  for (const allocation of allocations.docs) {
    const data = allocation.data() as { currency?: string; financialPeriod?: string };
    if (data.currency === saved.currency && data.financialPeriod) periods.add(data.financialPeriod);
  }
  for (const period of periods) await recomputePeriod(saved.currency, period);
}

export async function listAllocations(currency: string, period: string): Promise<EmployeeAllocation[]> {
  const profile = await requireOperationsProfile();
  const items = await readMonth<EmployeeAllocation>("employee_allocations", currency, period);
  if (profile?.role === "admin" || profile?.role === "hr_finance") {
    for (const allocation of items) {
      const productIds = [...new Set(allocation.allocations.map((slice) => slice.productId))];
      if (!allocation.productIds || allocation.productIds.join("|") !== productIds.join("|")) {
        await updateDoc(doc(database(), "employee_allocations", allocation.id), { productIds }).catch(() => undefined);
      }
      if (productIds.length > 0) {
        await updateDoc(doc(database(), "employees", allocation.employeeId), { productIds, updatedAt: new Date().toISOString() }).catch(() => undefined);
      }
    }
  }
  return items;
}

export async function listEmployeeCostLines(currency: string, period: string, productIds: string[]): Promise<EmployeeCostLine[]> {
  const profile = await currentProfile();
  if (!profile) permissionDenied();
  if (productIds.length === 0) return [];
  if (productIds.some((productId) => !canViewProductEmployeeShares(profile, productId))) permissionDenied();
  const groups = await Promise.all(
    productIds.map((productId) => readMonth<EmployeeCostLine>("employee_cost_lines", currency, period, where("productId", "==", productId))),
  );
  return groups.flat()
    .filter((line) => line.status === "posted" && productIds.includes(line.productId))
    .sort((a, b) => compareEmployeeCostNames(a.name, b.name) || a.productId.localeCompare(b.productId) || a.id.localeCompare(b.id));
}

async function refreshEmployeeShareProfiles(employee: Employee): Promise<void> {
  const snap = await getDocs(query(collection(database(), "employee_cost_lines"), where("employeeId", "==", employee.id)));
  if (snap.empty) return;
  const profile = {
    employeeCode: employee.employeeCode,
    name: employee.name,
    designation: employee.designation,
    team: employee.team,
    employmentStatus: employee.employmentStatus,
  };
  for (let index = 0; index < snap.docs.length; index += 400) {
    const batch = writeBatch(database());
    snap.docs.slice(index, index + 400).forEach((item) => batch.update(item.ref, profile));
    await batch.commit();
  }
}

export async function saveAllocation(input: Omit<EmployeeAllocation, "updatedAt" | "allocationTotalMinor">, actor: string, recompute = true): Promise<void> {
  await requireOperationsProfile();
  const allocations = prepareAllocation({
    amountMinor: input.monthlyCostMinor,
    method: "percentage",
    rows: input.allocations.map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
  });
  assertAllocationSlices(input.monthlyCostMinor, allocations);
  const now = new Date().toISOString();
  await setDoc(doc(database(), "employee_allocations", input.id), {
    employeeId: input.employeeId,
    financialPeriod: input.financialPeriod,
    currency: input.currency,
    monthlyCostMinor: input.monthlyCostMinor,
    allocations,
    allocationTotalMinor: allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
    productIds: [...new Set(allocations.map((slice) => slice.productId))],
    illustrative: input.illustrative,
    createdAt: input.createdAt || now,
    updatedAt: now,
    createdBy: input.createdBy || actor,
  });
  await updateDoc(doc(database(), "employees", input.employeeId), {
    productIds: [...new Set(allocations.map((slice) => slice.productId))],
    updatedAt: now,
  });
  if (recompute) await recomputePeriod(input.currency, input.financialPeriod);
}

export async function carryForwardAllocations(currency: string, from: string, to: string, actor: string): Promise<number> {
  await requireOperationsProfile();
  const [employees, previous, existing] = await Promise.all([listEmployees(), listAllocations(currency, from), listAllocations(currency, to)]);
  const covered = new Set(existing.map((allocation) => allocation.employeeId));
  let created = 0;
  for (const allocation of previous) {
    const employee = employees.find((item) => item.id === allocation.employeeId);
    if (!employee || employee.employmentStatus !== "active" || covered.has(employee.id)) continue;
    const slices = prepareAllocation({
      amountMinor: employee.monthlyCostMinor,
      method: "percentage",
      rows: allocation.allocations.map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
    });
    await saveAllocation(
      {
        id: `${employee.id}_${to}`,
        employeeId: employee.id,
        financialPeriod: to,
        currency,
        monthlyCostMinor: employee.monthlyCostMinor,
        allocations: slices,
        illustrative: false,
        createdAt: new Date().toISOString(),
        createdBy: actor,
      },
      actor,
      false,
    );
    created += 1;
  }
  const [previousCommon, currentCommon] = await Promise.all([listCommonEmployeeCosts(currency, from), listCommonEmployeeCosts(currency, to)]);
  const currentTeamIds = new Set(currentCommon.map((item) => commonEmployeeTeamId(item)));
  for (const team of previousCommon) {
    if (currentTeamIds.has(commonEmployeeTeamId(team))) continue;
    await saveCommonEmployeeCost({
      id: "",
      teamId: commonEmployeeTeamId(team),
      financialPeriod: to,
      currency,
      name: commonEmployeeGroupName(team.name),
      headcount: team.headcount,
      monthlyCostMinor: team.monthlyCostMinor,
      allocations: team.allocations,
      illustrative: false,
      createdAt: new Date().toISOString(),
      createdBy: actor,
    }, actor);
    created += 1;
  }
  if (created > 0) {
    await recomputePeriod(currency, to);
  }
  return created;
}

export async function carryForwardInfrastructure(currency: string, from: string, to: string, actor: string): Promise<number> {
  if (to <= FIRST_REPORTING_PERIOD) return 0;
  await requireOperationsProfile();
  const [previous, existing] = await Promise.all([listInfrastructure(currency, from), listInfrastructure(currency, to)]);
  const selected = new Set(infrastructureToCarry(previous, existing, to).map((item) => item.id));
  const now = new Date().toISOString();
  let created = 0;
  for (const source of previous) {
    if (!selected.has(source.id)) continue;
    await saveInfrastructure({
      id: carriedRecordId(source.id, to),
      name: source.name,
      infraCategory: source.infraCategory,
      amountMinor: source.amountMinor,
      currency: source.currency,
      transactionDate: carriedTransactionDate(source.transactionDate, to),
      financialPeriod: to,
      vendor: source.vendor,
      description: source.description,
      allocationMethod: source.allocationMethod,
      allocations: source.allocations.map((slice) => ({ ...slice })),
      notes: source.notes,
      illustrative: source.illustrative,
      createdBy: actor,
      createdAt: now,
      status: "posted",
      previousLineIds: [],
    }, actor, false);
    created += 1;
  }
  if (created > 0) await recomputePeriod(currency, to);
  return created;
}

const openMonthRuns = new Map<string, Promise<number>>();

export async function ensureOpenReportingMonth(actor: string): Promise<number> {
  const latest = latestReportingPeriod();
  const cached = openMonthRuns.get(latest);
  if (cached) return cached;
  const pending = openReportingMonth(actor, latest).catch(() => 0).finally(() => {
    setTimeout(() => openMonthRuns.delete(latest), 60_000);
  });
  openMonthRuns.set(latest, pending);
  return pending;
}

async function openReportingMonth(actor: string, latest: string): Promise<number> {
  if (functions) {
    try {
      const result = await httpsCallable(functions, "openReportingMonth")({});
      const data = result.data as { created?: number };
      return data.created ?? 0;
    } catch {
      // The scheduled function is the shared path. Admin and HR / Finance can still open the month from the client.
    }
  }
  const profile = await currentProfile();
  if (!profile || (profile.role !== "admin" && profile.role !== "hr_finance")) return 0;
  let created = 0;
  for (const currency of CURRENCIES) {
    await ensureRecurringExpenses(currency, latest).catch(() => 0);
    let cursor = shiftPeriod(FIRST_REPORTING_PERIOD, 1);
    for (let guard = 0; cursor <= latest && guard < 240; guard += 1) {
      const from = previousPeriod(cursor);
      created += await carryForwardAllocations(currency, from, cursor, actor);
      created += await carryForwardInfrastructure(currency, from, cursor, actor);
      cursor = shiftPeriod(cursor, 1);
    }
  }
  return created;
}

function withMarketingTotals(summary: FinancialSummary): FinancialSummary {
  const products = (summary.products ?? []).map((product) => ({
    ...product,
    marketingCostMinor: product.marketingCostMinor ?? 0,
    aiCostMinor: product.aiCostMinor ?? 0,
  })) as ProductFigures[];
  return {
    ...summary,
    marketingCostMinor: summary.marketingCostMinor ?? 0,
    aiCostMinor: summary.aiCostMinor ?? 0,
    products,
  };
}

export async function getSummary(currency: string, period: string, productId: string | null): Promise<FinancialSummary | null> {
  const snap = await getDoc(doc(database(), "financial_summaries", summaryDocId(currency, period, productId)));
  if (!snap.exists()) return null;
  return withMarketingTotals({ id: snap.id, ...(snap.data() as Omit<FinancialSummary, "id">) });
}

/** Missing summary documents fail Firestore reads because the rule checks resource.data. Treat that as no record. */
export async function getSummaryIfPresent(currency: string, period: string, productId: string | null): Promise<FinancialSummary | null> {
  try {
    return await getSummary(currency, period, productId);
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    const message = error instanceof Error ? error.message : "";
    if (code.includes("permission-denied") || code.includes("not-found") || /permission|not found/i.test(message)) return null;
    throw error;
  }
}

export async function recomputePeriod(currency: string, period: string): Promise<FinancialSummary> {
  const profile = await currentProfile();
  if (profile && profile.role !== "admin" && profile.role !== "hr_finance") {
    const existing = await getSummary(currency, period, profile.productIds[0] ?? null);
    if (existing) return existing;
    return {
      id: summaryDocId(currency, period, profile.productIds[0] ?? null),
      revenueMinor: 0,
      expenseMinor: 0,
      employeeCostMinor: 0,
      infrastructureCostMinor: 0,
      marketingCostMinor: 0,
      aiCostMinor: 0,
      otherExpenseMinor: 0,
      unallocatedExpenseMinor: 0,
      netContributionMinor: 0,
      marginBps: null,
      expenseRatioBps: null,
      activeProductCount: 0,
      employeeCount: 0,
      activeEmployeeCount: 0,
      totalEmployeeCostMinor: 0,
      allocatedEmployeeCostMinor: 0,
      unallocatedEmployeeCostMinor: 0,
      allocationCompletionBps: null,
      infraByCategory: [],
      expenseByCategory: [],
      products: [],
      reconciliationWarnings: [],
      currency,
      financialPeriod: period,
      scope: "product",
      productId: profile.productIds[0] ?? null,
      illustrative: false,
      updatedAt: new Date().toISOString(),
    };
  }
  if (!functions) throw new Error("Firebase Functions are not configured.");
  await httpsCallable(functions, "recomputePeriodCallable")({ currency, period });
  const refreshed = await getSummary(currency, period, null);
  if (refreshed) return refreshed;
  return {
    id: summaryDocId(currency, period, null),
    revenueMinor: 0,
    expenseMinor: 0,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor: 0,
    aiCostMinor: 0,
    otherExpenseMinor: 0,
    unallocatedExpenseMinor: 0,
    netContributionMinor: 0,
    marginBps: null,
    expenseRatioBps: null,
    activeProductCount: 0,
    employeeCount: 0,
    activeEmployeeCount: 0,
    totalEmployeeCostMinor: 0,
    allocatedEmployeeCostMinor: 0,
    unallocatedEmployeeCostMinor: 0,
    allocationCompletionBps: null,
    infraByCategory: [],
    expenseByCategory: [],
    products: [],
    reconciliationWarnings: [],
    currency,
    financialPeriod: period,
    scope: "company",
    productId: null,
    illustrative: false,
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteIllustrativeData(): Promise<number> {
  await requireAdminProfile();
  const names = [
    "products",
    "revenue",
    "expenses",
    "expense_lines",
    "marketing_costs",
    "marketing_cost_lines",
    "ai_costs",
    "ai_cost_lines",
    "employees",
    "employee_allocations",
    "employee_cost_lines",
    "infrastructure_costs",
    "infrastructure_lines",
    "financial_summaries",
  ];
  let removed = 0;
  for (const name of names) {
    const snap = await getDocs(query(collection(database(), name), where("illustrative", "==", true), limit(450)));
    if (snap.empty) continue;
    const batch = writeBatch(database());
    snap.docs.forEach((item) => batch.delete(item.ref));
    await batch.commit();
    removed += snap.size;
  }
  const settings = await getSettings();
  await saveSettings({ ...settings, sampleData: false });
  return removed;
}

export function newId(name: string): string {
  return doc(collection(database(), name)).id;
}
