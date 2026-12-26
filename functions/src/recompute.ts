import { getFirestore, type Firestore, type WriteBatch } from "firebase-admin/firestore";
import { buildEmployeeCostLines, commonCostLineDesignation, commonEmployeeGroupName, employeeCostLineBody } from "../../shared/employee-costs";
import { buildPeriodSummary, productView, summaryDocId, summaryInputFromPlain } from "../../shared/finance";

interface CommonCostDoc {
  name?: string;
  headcount?: number;
  monthlyCostMinor?: number;
  allocations?: { productId: string; amountMinor: number; percentBps?: number }[];
  illustrative?: boolean;
}

export async function recomputePeriod(currency: string, financialPeriod: string): Promise<void> {
  const db = getFirestore();
  const settings = await db.collection("settings").doc("app").get();
  if (settings.data()?.seedInProgress === true) return;
  const [products, revenues, expenses, marketing, ai, infrastructure, allocations, employees, commonSnap] = await Promise.all([
    db.collection("products").get(),
    db.collection("revenue").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("expenses").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("marketing_costs").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("ai_costs").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("infrastructure_costs").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("employee_allocations").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("employees").get(),
    db.collection("common_employee_costs").get(),
  ]);
  const commons = commonSnap.docs
    .map((item) => ({ id: item.id, ...(item.data() as CommonCostDoc & { currency?: string; financialPeriod?: string }) }))
    .filter((item) => item.currency === currency && item.financialPeriod === financialPeriod && (item.headcount ?? 0) > 0);
  const productRows = products.docs.map((item) => ({ id: item.id, ...(item.data() as { status: string; archived: boolean }) }));
  const revenueRows = revenues.docs.map((item) => ({ id: item.id, ...(item.data() as { productId: string; amountMinor: number; status: "posted" | "void" }) }));
  const expenseRows = expenses.docs.map((item) => {
    const data = item.data() as { amountMinor: number; categoryId: string; status: "posted" | "void"; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, amountMinor: data.amountMinor, categoryId: data.categoryId, status: data.status, allocations: data.allocations ?? [] };
  });
  const marketingRows = marketing.docs.map((item) => {
    const data = item.data() as { amountMinor: number; categoryId: string; status: "posted" | "void"; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, amountMinor: data.amountMinor, categoryId: data.categoryId, status: data.status, allocations: data.allocations ?? [] };
  });
  const aiRows = ai.docs.map((item) => {
    const data = item.data() as { amountMinor: number; categoryId: string; status: "posted" | "void"; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, amountMinor: data.amountMinor, categoryId: data.categoryId, status: data.status, allocations: data.allocations ?? [] };
  });
  const infraRows = infrastructure.docs.map((item) => {
    const data = item.data() as { amountMinor: number; infraCategory: string; status: "posted" | "void"; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, amountMinor: data.amountMinor, infraCategory: data.infraCategory, status: data.status, allocations: data.allocations ?? [] };
  });
  const allocationRows = allocations.docs.map((item) => {
    const data = item.data() as { employeeId: string; monthlyCostMinor: number; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, employeeId: data.employeeId, monthlyCostMinor: data.monthlyCostMinor, allocations: data.allocations ?? [] };
  });
  const employeeRows: { id: string; employmentStatus: "active" | "inactive"; monthlyCostMinor: number; headcount?: number }[] = employees.docs.map((item) => {
    const data = item.data() as { employmentStatus: "active" | "inactive"; monthlyCostMinor: number };
    return { id: item.id, employmentStatus: data.employmentStatus, monthlyCostMinor: data.monthlyCostMinor };
  });
  for (const common of commons) {
    employeeRows.push({ id: common.id, employmentStatus: "active", monthlyCostMinor: common.monthlyCostMinor ?? 0, headcount: common.headcount ?? 0 });
    allocationRows.push({ id: common.id, employeeId: common.id, monthlyCostMinor: common.monthlyCostMinor ?? 0, allocations: common.allocations ?? [] });
  }
  const body = buildPeriodSummary(summaryInputFromPlain({
    financialPeriod,
    products: productRows,
    revenues: revenueRows,
    expenses: expenseRows,
    marketing: marketingRows,
    ai: aiRows,
    infrastructure: infraRows,
    employeeAllocations: allocationRows,
    employees: employeeRows,
  }));
  const postedSources = [...revenues.docs, ...expenses.docs, ...marketing.docs, ...ai.docs, ...infrastructure.docs].filter((item) => item.data().status === "posted");
  const illustrative = postedSources.length > 0 && postedSources.every((item) => item.data().illustrative === true) && allocations.docs.every((item) => item.data().illustrative === true);
  const updatedAt = new Date().toISOString();
  const batch = db.batch();
  batch.set(db.collection("financial_summaries").doc(summaryDocId(currency, financialPeriod, null)), {
    ...body,
    currency,
    financialPeriod,
    scope: "company",
    productId: null,
    illustrative,
    updatedAt,
  });
  for (const product of productRows) {
    batch.set(db.collection("financial_summaries").doc(summaryDocId(currency, financialPeriod, product.id)), {
      ...productView(body, product.id),
      currency,
      financialPeriod,
      scope: "product",
      productId: product.id,
      illustrative,
      updatedAt,
    });
  }
  await batch.commit();
  await sanitizeAllocatedLineTotals(db, currency, financialPeriod);
  const lineAllocations = allocations.docs.map((item) => {
    const data = item.data() as { employeeId: string; allocations: { productId: string; amountMinor: number; percentBps?: number }[]; illustrative?: boolean };
    return { id: item.id, employeeId: data.employeeId, allocations: data.allocations ?? [], illustrative: data.illustrative === true };
  });
  const lineEmployees = employees.docs.map((item) => {
    const data = item.data() as { employeeCode?: string; name?: string; designation?: string; team?: string; employmentStatus: "active" | "inactive" };
    return {
      id: item.id,
      employeeCode: data.employeeCode ?? "",
      name: data.name ?? "",
      designation: data.designation ?? "",
      team: data.team ?? "",
      employmentStatus: data.employmentStatus,
    };
  });
  for (const common of commons) {
    lineAllocations.push({ id: common.id, employeeId: common.id, allocations: common.allocations ?? [], illustrative: common.illustrative === true });
    lineEmployees.push({ id: common.id, employeeCode: "", name: commonEmployeeGroupName(common.name), designation: commonCostLineDesignation(), team: "Common", employmentStatus: "active" });
  }
  await syncEmployeeCostLines(db, currency, financialPeriod, lineAllocations, lineEmployees);
}

async function syncEmployeeCostLines(
  db: Firestore,
  currency: string,
  financialPeriod: string,
  allocations: { id: string; employeeId: string; allocations: { productId: string; amountMinor: number; percentBps?: number }[]; illustrative: boolean }[],
  employees: { id: string; employeeCode: string; name: string; designation: string; team: string; employmentStatus: "active" | "inactive" }[],
): Promise<void> {
  const people = new Map(employees.map((employee) => [employee.id, employee]));
  const desired = new Map<string, Record<string, unknown>>();
  for (const allocation of allocations) {
    const employee = people.get(allocation.employeeId);
    if (!employee || employee.name.trim().length < 2) continue;
    for (const line of buildEmployeeCostLines({
      allocationId: allocation.id,
      employee,
      financialPeriod,
      currency,
      allocations: allocation.allocations,
      illustrative: allocation.illustrative,
      status: "posted",
    })) {
      desired.set(line.id, employeeCostLineBody(line));
    }
  }
  const existing = await db.collection("employee_cost_lines").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get();
  let batch: WriteBatch = db.batch();
  let count = 0;
  const flush = async () => {
    if (count === 0) return;
    await batch.commit();
    batch = db.batch();
    count = 0;
  };
  for (const [id, data] of desired) {
    batch.set(db.collection("employee_cost_lines").doc(id), data);
    count += 1;
    if (count === 400) await flush();
  }
  for (const item of existing.docs) {
    if (desired.has(item.id)) continue;
    batch.delete(item.ref);
    count += 1;
    if (count === 400) await flush();
  }
  await flush();
}

async function sanitizeAllocatedLineTotals(db: Firestore, currency: string, financialPeriod: string): Promise<void> {
  const collections = ["expense_lines", "infrastructure_lines", "marketing_cost_lines", "ai_cost_lines"] as const;
  for (const name of collections) {
    const snap = await db.collection(name).where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get();
    let batch: WriteBatch = db.batch();
    let count = 0;
    const flush = async () => {
      if (count === 0) return;
      await batch.commit();
      batch = db.batch();
      count = 0;
    };
    for (const item of snap.docs) {
      const amountMinor = item.get("amountMinor");
      const updates: Record<string, unknown> = {};
      if (typeof amountMinor === "number" && item.get("totalAmountMinor") !== amountMinor) updates.totalAmountMinor = amountMinor;
      if (Object.keys(updates).length === 0) continue;
      batch.update(item.ref, updates);
      count += 1;
      if (count === 400) await flush();
    }
    await flush();
  }
}
