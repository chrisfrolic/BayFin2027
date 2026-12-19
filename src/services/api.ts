import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from "firebase/firestore";
import { buildEmployeeCostLines, employeeCostLineBody } from "@shared/employee-costs";
import {
  buildPeriodSummary,
  prepareAllocation,
  productView,
  summaryDocId,
  summaryInputFromPlain,
  type LedgerEmployee,
  type LedgerEmployeeAllocation,
  type LedgerExpense,
  type LedgerInfrastructure,
  type LedgerRevenue,
} from "@shared/finance";
import type {
  AppSettings,
  Category,
  Employee,
  EmployeeAllocation,
  EmployeeCostLine,
  ExpenseLine,
  ExpenseRecord,
  FinancialSummary,
  InfrastructureCost,
  InfrastructureLine,
  Product,
  RevenueRecord,
  UserProfile,
} from "@shared/types";
import { database } from "@/lib/firebase";
import { slugify } from "@/lib/utils";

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
  const items = await readFiltered<Product>("products", []);
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveProduct(input: Omit<Product, "createdAt" | "updatedAt"> & { createdAt?: string }, actor: string): Promise<void> {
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
  await updateDoc(doc(database(), "products", product.id), { archived, updatedAt: new Date().toISOString() });
}

export async function listCategories(kind: "revenue_categories" | "expense_categories"): Promise<Category[]> {
  const items = await readFiltered<Category>(kind, []);
  return items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export async function saveCategory(
  kind: "revenue_categories" | "expense_categories",
  input: { id?: string; name: string; sortOrder: number; active: boolean },
): Promise<void> {
  const id = input.id ?? doc(collection(database(), kind)).id;
  const existing = input.id ? await getDoc(doc(database(), kind, id)) : null;
  await setDoc(doc(database(), kind, id), {
    name: input.name.trim(),
    slug: slugify(input.name),
    sortOrder: input.sortOrder,
    active: input.active,
    createdAt: existing?.exists() ? String(existing.data().createdAt) : new Date().toISOString(),
  });
}

export async function getSettings(): Promise<AppSettings> {
  const snap = await getDoc(doc(database(), "settings", "app"));
  if (!snap.exists()) {
    return { companyName: "TargetBay", defaultCurrency: "USD", financialYearStartMonth: 1, sampleData: false };
  }
  return snap.data() as AppSettings;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await setDoc(doc(database(), "settings", "app"), settings);
}

export async function listUsers(): Promise<UserProfile[]> {
  const items = await readFiltered<UserProfile>("users", []);
  return items.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function updateUserAccess(user: UserProfile): Promise<void> {
  await updateDoc(doc(database(), "users", user.id), {
    displayName: user.displayName.trim(),
    role: user.role,
    productIds: user.productIds,
    companyAccess: user.companyAccess,
    updatedAt: new Date().toISOString(),
  });
}

async function readMonth<T extends { id: string }>(name: string, currency: string, period: string, extra?: QueryConstraint): Promise<T[]> {
  const constraints: QueryConstraint[] = [where("currency", "==", currency), where("financialPeriod", "==", period)];
  if (extra) constraints.push(extra);
  return readFiltered<T>(name, constraints);
}

export async function listRevenue(currency: string, period: string, scope: AccessScope): Promise<RevenueRecord[]> {
  if (scope.company) return readMonth<RevenueRecord>("revenue", currency, period);
  const groups = await Promise.all(
    scope.productIds.map((productId) => readMonth<RevenueRecord>("revenue", currency, period, where("productId", "==", productId))),
  );
  return groups.flat();
}

export async function saveRevenue(input: Omit<RevenueRecord, "updatedAt">, actor: string): Promise<void> {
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
  await updateDoc(doc(database(), "revenue", record.id), { status: "void", updatedAt: new Date().toISOString() });
  await recomputePeriod(record.currency, record.financialPeriod);
}

export async function listExpenses(currency: string, period: string): Promise<ExpenseRecord[]> {
  return readMonth<ExpenseRecord>("expenses", currency, period);
}

export async function listExpenseLines(currency: string, period: string, productIds: string[]): Promise<ExpenseLine[]> {
  const groups = await Promise.all(
    productIds.map((productId) => readMonth<ExpenseLine>("expense_lines", currency, period, where("productId", "==", productId))),
  );
  return groups.flat();
}

export async function saveExpense(input: Omit<ExpenseRecord, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds"> & { previousLineIds?: string[] }, actor: string): Promise<void> {
  const now = new Date().toISOString();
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
  };
  const batch = writeBatch(database());
  batch.set(doc(database(), "expenses", input.id), payload);
  for (const oldId of input.previousLineIds ?? []) {
    if (!lineIds.includes(oldId)) batch.update(doc(database(), "expense_lines", oldId), { status: "void" });
  }
  for (const slice of input.allocations) {
    const line: Omit<ExpenseLine, "id"> = {
      expenseId: input.id,
      productId: slice.productId,
      categoryId: input.categoryId,
      name: payload.name,
      amountMinor: slice.amountMinor,
      totalAmountMinor: input.amountMinor,
      currency: input.currency,
      transactionDate: input.transactionDate,
      financialPeriod: input.financialPeriod,
      vendor: payload.vendor,
      description: payload.description,
      illustrative: input.illustrative,
      status: input.status,
    };
    batch.set(doc(database(), "expense_lines", `${input.id}_${slice.productId}`), line);
  }
  await batch.commit();
  await recomputePeriod(input.currency, input.financialPeriod);
}

export async function voidExpense(record: ExpenseRecord): Promise<void> {
  const batch = writeBatch(database());
  const updatedAt = new Date().toISOString();
  batch.update(doc(database(), "expenses", record.id), { status: "void", updatedAt });
  for (const lineId of record.lineIds) batch.update(doc(database(), "expense_lines", lineId), { status: "void" });
  await batch.commit();
  await recomputePeriod(record.currency, record.financialPeriod);
}

export async function listInfrastructure(currency: string, period: string): Promise<InfrastructureCost[]> {
  return readMonth<InfrastructureCost>("infrastructure_costs", currency, period);
}

export async function listInfrastructureLines(currency: string, period: string, productIds: string[]): Promise<InfrastructureLine[]> {
  const groups = await Promise.all(
    productIds.map((productId) => readMonth<InfrastructureLine>("infrastructure_lines", currency, period, where("productId", "==", productId))),
  );
  return groups.flat();
}

export async function saveInfrastructure(
  input: Omit<InfrastructureCost, "updatedAt" | "allocationTotalMinor" | "productIds" | "lineIds"> & { previousLineIds?: string[] },
  actor: string,
): Promise<void> {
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
      totalAmountMinor: input.amountMinor,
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
  await recomputePeriod(input.currency, input.financialPeriod);
}

export async function voidInfrastructure(record: InfrastructureCost): Promise<void> {
  const batch = writeBatch(database());
  batch.update(doc(database(), "infrastructure_costs", record.id), { status: "void", updatedAt: new Date().toISOString() });
  for (const lineId of record.lineIds) batch.update(doc(database(), "infrastructure_lines", lineId), { status: "void" });
  await batch.commit();
  await recomputePeriod(record.currency, record.financialPeriod);
}

export async function listEmployees(): Promise<Employee[]> {
  const items = await readFiltered<Employee>("employees", []);
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveEmployee(input: Omit<Employee, "updatedAt">, actor: string): Promise<void> {
  const now = new Date().toISOString();
  const employees = await listEmployees();
  const employeeCode = input.employeeCode.trim();
  const duplicate = employeeCode
    ? employees.find((employee) => employee.employeeCode.toLowerCase() === employeeCode.toLowerCase() && employee.id !== input.id)
    : undefined;
  if (duplicate) throw new Error("An employee with this ID already exists.");
  const saved: Employee = {
    id: input.id,
    employeeCode: input.employeeCode.trim().toUpperCase(),
    name: input.name.trim(),
    designation: input.designation.trim(),
    team: input.team.trim(),
    employmentStatus: input.employmentStatus,
    joiningDate: input.joiningDate,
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
    illustrative: saved.illustrative,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
    createdBy: saved.createdBy,
  });
  await refreshEmployeeShareProfiles(saved);
}

export async function listAllocations(currency: string, period: string): Promise<EmployeeAllocation[]> {
  return readMonth<EmployeeAllocation>("employee_allocations", currency, period);
}

export async function listEmployeeCostLines(currency: string, period: string, productIds: string[]): Promise<EmployeeCostLine[]> {
  if (productIds.length === 0) return [];
  const groups = await Promise.all(
    productIds.map((productId) => readMonth<EmployeeCostLine>("employee_cost_lines", currency, period, where("productId", "==", productId))),
  );
  return groups.flat().filter((line) => line.status === "posted");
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

async function syncEmployeeCostLines(currency: string, period: string, allocations: EmployeeAllocation[], employees: Employee[]): Promise<void> {
  const people = new Map(employees.map((employee) => [employee.id, employee]));
  const desired = new Map<string, Omit<EmployeeCostLine, "id">>();
  for (const allocation of allocations) {
    const employee = people.get(allocation.employeeId);
    if (!employee || employee.name.trim().length < 2) continue;
    for (const line of buildEmployeeCostLines({
      allocationId: allocation.id,
      employee,
      financialPeriod: period,
      currency,
      allocations: allocation.allocations,
      illustrative: allocation.illustrative,
      status: "posted",
    })) {
      desired.set(line.id, employeeCostLineBody(line));
    }
  }
  const existing = await readMonth<EmployeeCostLine>("employee_cost_lines", currency, period);
  const operations: { id: string; data?: Omit<EmployeeCostLine, "id"> }[] = [];
  for (const [id, data] of desired) operations.push({ id, data });
  for (const line of existing) {
    if (!desired.has(line.id)) operations.push({ id: line.id });
  }
  for (let index = 0; index < operations.length; index += 400) {
    const batch = writeBatch(database());
    for (const operation of operations.slice(index, index + 400)) {
      const reference = doc(database(), "employee_cost_lines", operation.id);
      if (operation.data) batch.set(reference, operation.data);
      else batch.delete(reference);
    }
    await batch.commit();
  }
}

export async function saveAllocation(input: Omit<EmployeeAllocation, "updatedAt" | "allocationTotalMinor">, actor: string, recompute = true): Promise<void> {
  const now = new Date().toISOString();
  await setDoc(doc(database(), "employee_allocations", input.id), {
    employeeId: input.employeeId,
    financialPeriod: input.financialPeriod,
    currency: input.currency,
    monthlyCostMinor: input.monthlyCostMinor,
    allocations: input.allocations,
    allocationTotalMinor: input.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
    illustrative: input.illustrative,
    createdAt: input.createdAt || now,
    updatedAt: now,
    createdBy: input.createdBy || actor,
  });
  if (recompute) await recomputePeriod(input.currency, input.financialPeriod);
}

export async function carryForwardAllocations(currency: string, from: string, to: string, actor: string): Promise<number> {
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
  if (created > 0) await recomputePeriod(currency, to);
  return created;
}

export async function getSummary(currency: string, period: string, productId: string | null): Promise<FinancialSummary | null> {
  const snap = await getDoc(doc(database(), "financial_summaries", summaryDocId(currency, period, productId)));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<FinancialSummary, "id">) };
}

export async function recomputePeriod(currency: string, period: string): Promise<FinancialSummary> {
  const [products, revenues, expenses, infrastructure, employeeAllocations, employees] = await Promise.all([
    listProducts(),
    readMonth<RevenueRecord>("revenue", currency, period),
    readMonth<ExpenseRecord>("expenses", currency, period),
    readMonth<InfrastructureCost>("infrastructure_costs", currency, period),
    readMonth<EmployeeAllocation>("employee_allocations", currency, period),
    listEmployees(),
  ]);
  const body = buildPeriodSummary(
    summaryInputFromPlain({
      financialPeriod: period,
      products,
      revenues: revenues as LedgerRevenue[],
      expenses: expenses.map((expense) => ({
        id: expense.id,
        amountMinor: expense.amountMinor,
        categoryId: expense.categoryId,
        status: expense.status,
        allocations: expense.allocations,
      })) satisfies LedgerExpense[],
      infrastructure: infrastructure.map((item) => ({
        id: item.id,
        amountMinor: item.amountMinor,
        infraCategory: item.infraCategory,
        status: item.status,
        allocations: item.allocations,
      })) satisfies LedgerInfrastructure[],
      employeeAllocations: employeeAllocations.map((allocation) => ({
        id: allocation.id,
        employeeId: allocation.employeeId,
        monthlyCostMinor: allocation.monthlyCostMinor,
        allocations: allocation.allocations,
      })) satisfies LedgerEmployeeAllocation[],
      employees: employees.map((employee) => ({
        id: employee.id,
        employmentStatus: employee.employmentStatus,
        monthlyCostMinor: employee.monthlyCostMinor,
      })) satisfies LedgerEmployee[],
    }),
  );
  const posted = [...revenues, ...expenses, ...infrastructure].filter((record) => record.status === "posted");
  const illustrative = posted.length > 0 && posted.every((record) => record.illustrative) && employeeAllocations.every((allocation) => allocation.illustrative);
  const updatedAt = new Date().toISOString();
  const company = {
    ...body,
    currency,
    financialPeriod: period,
    scope: "company" as const,
    productId: null,
    illustrative,
    updatedAt,
  };
  const documents: { id: string; data: Record<string, unknown> }[] = [{ id: summaryDocId(currency, period, null), data: company }];
  for (const product of products) {
    documents.push({
      id: summaryDocId(currency, period, product.id),
      data: {
        ...productView(body, product.id),
        currency,
        financialPeriod: period,
        scope: "product",
        productId: product.id,
        illustrative,
        updatedAt,
      },
    });
  }
  for (let index = 0; index < documents.length; index += 400) {
    const batch = writeBatch(database());
    for (const item of documents.slice(index, index + 400)) batch.set(doc(database(), "financial_summaries", item.id), item.data);
    await batch.commit();
  }
  await syncEmployeeCostLines(currency, period, employeeAllocations, employees);
  return { id: documents[0].id, ...(company as Omit<FinancialSummary, "id">) };
}

export async function deleteIllustrativeData(): Promise<number> {
  const names = [
    "products",
    "revenue",
    "expenses",
    "expense_lines",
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
