import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { commonEmployeeGroupName, commonEmployeeTeamId } from "../../shared/employee-costs";
import { prepareAllocation } from "../../shared/finance";
import { carriedRecordId, carriedTransactionDate, infrastructureToCarry } from "../../shared/open-month";
import { FIRST_REPORTING_PERIOD, previousPeriod, shiftPeriod } from "../../shared/periods";
import type { AllocationSlice, Employee, EmployeeAllocation, InfrastructureCost } from "../../shared/types";
import { generateRecurringExpenses } from "./recurring";
import { recomputePeriod } from "./recompute";

interface CommonDoc {
  id: string;
  teamId?: string;
  name?: string;
  headcount?: number;
  monthlyCostMinor?: number;
  currency?: string;
  financialPeriod?: string;
  allocations?: AllocationSlice[];
  illustrative?: boolean;
}

async function currenciesInUse(db: Firestore): Promise<string[]> {
  const names = ["expenses", "infrastructure_costs", "employee_allocations", "common_employee_costs", "revenue", "ai_costs"];
  const found = new Set<string>();
  for (const name of names) {
    const snap = await db.collection(name).select("currency").get();
    for (const item of snap.docs) {
      const currency = item.get("currency");
      if (typeof currency === "string" && /^[A-Z]{3}$/.test(currency)) found.add(currency);
    }
  }
  return [...found];
}

async function carryEmployees(db: Firestore, currency: string, from: string, to: string, now: string): Promise<number> {
  const [employeeSnap, previousSnap, existingSnap, commonSnap] = await Promise.all([
    db.collection("employees").get(),
    db.collection("employee_allocations").where("currency", "==", currency).where("financialPeriod", "==", from).get(),
    db.collection("employee_allocations").where("currency", "==", currency).where("financialPeriod", "==", to).get(),
    db.collection("common_employee_costs").where("currency", "==", currency).get(),
  ]);
  const employees = new Map(employeeSnap.docs.map((item) => [item.id, { id: item.id, ...(item.data() as Omit<Employee, "id">) }]));
  const covered = new Set(existingSnap.docs.map((item) => String(item.get("employeeId") ?? "")));
  let created = 0;
  for (const item of previousSnap.docs) {
    const allocation = { id: item.id, ...(item.data() as Omit<EmployeeAllocation, "id">) };
    const employee = employees.get(allocation.employeeId);
    if (!employee || employee.employmentStatus !== "active" || covered.has(employee.id)) continue;
    const slices = prepareAllocation({
      amountMinor: employee.monthlyCostMinor,
      method: "percentage",
      rows: allocation.allocations.map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
    });
    const id = `${employee.id}_${to}`;
    await db.collection("employee_allocations").doc(id).set({
      employeeId: employee.id,
      financialPeriod: to,
      currency,
      monthlyCostMinor: employee.monthlyCostMinor,
      allocations: slices,
      allocationTotalMinor: slices.reduce((sum, slice) => sum + slice.amountMinor, 0),
      productIds: [...new Set(slices.map((slice) => slice.productId))],
      illustrative: false,
      createdAt: now,
      updatedAt: now,
      createdBy: "system",
    });
    created += 1;
  }
  const commons = commonSnap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<CommonDoc, "id">) }));
  const previousCommon = commons.filter((item) => item.financialPeriod === from && (item.headcount ?? 0) > 0);
  const currentTeamIds = new Set(commons.filter((item) => item.financialPeriod === to && (item.headcount ?? 0) > 0).map((item) => commonEmployeeTeamId(item)));
  for (const team of previousCommon) {
    if (currentTeamIds.has(commonEmployeeTeamId(team))) continue;
    const monthlyCostMinor = team.monthlyCostMinor ?? 0;
    const slices = prepareAllocation({
      amountMinor: monthlyCostMinor,
      method: "percentage",
      rows: (team.allocations ?? []).map((slice) => ({ productId: slice.productId, percentBps: slice.percentBps })),
    });
    const id = db.collection("common_employee_costs").doc().id;
    await db.collection("common_employee_costs").doc(id).set({
      teamId: commonEmployeeTeamId(team),
      financialPeriod: to,
      currency,
      name: commonEmployeeGroupName(team.name),
      headcount: team.headcount,
      unitCostMinor: monthlyCostMinor,
      monthlyCostMinor,
      allocations: slices,
      allocationTotalMinor: slices.reduce((sum, slice) => sum + slice.amountMinor, 0),
      productIds: [...new Set(slices.map((slice) => slice.productId))],
      illustrative: false,
      createdAt: now,
      updatedAt: now,
      createdBy: "system",
    });
    created += 1;
  }
  return created;
}

async function carryInfrastructure(db: Firestore, currency: string, from: string, to: string, now: string): Promise<number> {
  const [previousSnap, existingSnap] = await Promise.all([
    db.collection("infrastructure_costs").where("currency", "==", currency).where("financialPeriod", "==", from).get(),
    db.collection("infrastructure_costs").where("currency", "==", currency).where("financialPeriod", "==", to).get(),
  ]);
  const previous = previousSnap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<InfrastructureCost, "id">) }));
  const existing = existingSnap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<InfrastructureCost, "id">) }));
  const selected = new Set(infrastructureToCarry(previous, existing, to).map((item) => item.id));
  let created = 0;
  for (const source of previous) {
    if (!selected.has(source.id)) continue;
    const id = carriedRecordId(source.id, to);
    const transactionDate = carriedTransactionDate(source.transactionDate, to);
    const allocations = source.allocations.map((slice) => ({ ...slice }));
    const lineIds = allocations.map((slice) => `${id}_${slice.productId}`);
    const batch = db.batch();
    batch.set(db.collection("infrastructure_costs").doc(id), {
      name: source.name,
      infraCategory: source.infraCategory,
      amountMinor: source.amountMinor,
      currency: source.currency,
      transactionDate,
      financialPeriod: to,
      vendor: source.vendor,
      description: source.description,
      allocationMethod: source.allocationMethod,
      allocations,
      allocationTotalMinor: allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
      productIds: allocations.map((slice) => slice.productId),
      lineIds,
      notes: source.notes,
      illustrative: source.illustrative,
      createdBy: "system",
      createdAt: now,
      updatedAt: now,
      status: "posted",
    });
    for (const slice of allocations) {
      batch.set(db.collection("infrastructure_lines").doc(`${id}_${slice.productId}`), {
        infrastructureId: id,
        productId: slice.productId,
        infraCategory: source.infraCategory,
        name: source.name,
        amountMinor: slice.amountMinor,
        totalAmountMinor: slice.amountMinor,
        currency: source.currency,
        transactionDate,
        financialPeriod: to,
        vendor: source.vendor,
        description: source.description,
        illustrative: source.illustrative,
        status: "posted",
      });
    }
    await batch.commit();
    created += 1;
  }
  return created;
}

/** Open each month after December 2026 through the current month. Earlier months are not rewritten. */
export async function openReportingMonths(throughPeriod: string): Promise<number> {
  let created = await generateRecurringExpenses(throughPeriod);
  if (throughPeriod <= FIRST_REPORTING_PERIOD) return created;
  const db = getFirestore();
  const currencies = await currenciesInUse(db);
  const now = new Date().toISOString();
  const touched = new Set<string>();
  let cursor = shiftPeriod(FIRST_REPORTING_PERIOD, 1);
  for (let guard = 0; cursor <= throughPeriod && guard < 240; guard += 1) {
    const from = previousPeriod(cursor);
    for (const currency of currencies) {
      const employees = await carryEmployees(db, currency, from, cursor, now);
      const infrastructure = await carryInfrastructure(db, currency, from, cursor, now);
      if (employees + infrastructure > 0) touched.add(`${currency}|${cursor}`);
      created += employees + infrastructure;
    }
    cursor = shiftPeriod(cursor, 1);
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
  return created;
}
