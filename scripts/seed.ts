/**
 * Loads illustrative BayIQ data into the local Firebase emulators only.
 * This script forces the emulator hosts and will not write to a cloud project.
 */
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { buildPeriodSummary, prepareAllocation, productView, splitByBasisPoints, summaryDocId, summaryInputFromPlain } from "../shared/finance";
import { ILLUSTRATIVE_INFRA, ILLUSTRATIVE_PRODUCTS, INFRA_SPLIT_BPS, productExpenseMinor } from "../shared/illustrative";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

function emulatorProjectId(): string {
  try {
    const env = readFileSync(new URL("../.env.development", import.meta.url), "utf8");
    const match = env.match(/^VITE_FIREBASE_PROJECT_ID=(.+)$/m);
    const projectId = match?.[1]?.trim();
    if (projectId) return projectId;
  } catch {
    // Fall back when the development env file is absent.
  }
  return "demo-bayiq";
}

const NOW = "2026-12-16T00:00:00.000Z";
const OPEN_MONTH = new Date(2026, 11, 16);
const SHARES = [
  { productId: "bayengage", percentBps: 4000 },
  { productId: "bayreviews", percentBps: 2000 },
  { productId: "bayrewards", percentBps: 1200 },
  { productId: "inboxeagle", percentBps: 1600 },
  { productId: "cuezoe", percentBps: 1200 },
];
const HISTORY: [string, number, number][] = [
  ["2026-01", 9_800_000, 4_620_000],
  ["2026-02", 10_120_000, 4_710_000],
  ["2026-03", 10_450_000, 4_840_000],
  ["2026-04", 10_300_000, 4_780_000],
  ["2026-05", 10_780_000, 4_920_000],
  ["2026-06", 11_040_000, 5_010_000],
  ["2026-07", 10_890_000, 4_960_000],
  ["2026-08", 11_260_000, 5_140_000],
  ["2026-09", 11_520_000, 5_200_000],
  ["2026-10", 11_680_000, 5_280_000],
  ["2026-11", 11_940_000, 5_360_000],
];
const FIRST = ["Asha", "Vikram", "Meera", "Arjun", "Leela", "Rohan", "Nisha", "Kiran", "Divya", "Sanjay", "Priya", "Rahul", "Anika", "Dev", "Maya", "Arun", "Tara", "Nikhil", "Sana", "Omar"];
const LAST = ["Iyer", "Shah", "Menon", "Kapoor", "Das", "Nair", "Reddy", "Khan"];
const TEAMS = ["Engineering", "Product", "Marketing", "Customer Success", "Operations", "Finance"];
const ROLES = ["Product Engineer", "Designer", "Analyst", "Support Lead", "Marketer", "Operator"];

interface Slice {
  productId: string;
  percentBps: number;
  amountMinor: number;
}
interface RevenueDoc {
  id: string;
  productId: string;
  categoryId: string;
  amountMinor: number;
  status: "posted";
}
interface ExpenseDoc {
  id: string;
  amountMinor: number;
  categoryId: string;
  status: "posted";
  allocations: Slice[];
  name: string;
  vendor: string;
  expenseType: "direct" | "shared" | "company";
  allocationMethod: string;
}
interface InfraDoc {
  id: string;
  amountMinor: number;
  infraCategory: string;
  status: "posted";
  allocations: Slice[];
  name: string;
  vendor: string;
  allocationMethod: string;
}

function person(index: number) {
  return `${FIRST[index % FIRST.length]} ${LAST[Math.floor(index / FIRST.length) % LAST.length]}`;
}

function divide(total: number, count: number): number[] {
  const base = Math.floor(total / count);
  let remainder = total - base * count;
  const values = Array.from({ length: count }, () => base);
  for (let index = 0; remainder > 0; index += 1) {
    values[index] += 1;
    remainder -= 1;
  }
  for (let index = 0; index < count - 1; index += 1) {
    const wobble = ((index * 17) % 9) - 4;
    if (values[index] + wobble > 5_000 && values[count - 1] - wobble > 5_000) {
      values[index] += wobble;
      values[count - 1] -= wobble;
    }
  }
  if (values.reduce((sum, value) => sum + value, 0) !== total) throw new Error("Employee cost split failed.");
  return values;
}

async function clearCollection(db: Firestore, name: string) {
  const snap = await db.collection(name).get();
  for (let index = 0; index < snap.docs.length; index += 400) {
    const batch = db.batch();
    snap.docs.slice(index, index + 400).forEach((item) => batch.delete(item.ref));
    if (snap.docs.length) await batch.commit();
  }
}

async function main() {
  try {
    await fetch("http://127.0.0.1:8080/");
    await fetch("http://127.0.0.1:9099/");
  } catch {
    console.error("The Firebase emulators are not running. Start them with npm run emulators, then run npm run seed.");
    process.exit(1);
  }

  const projectId = emulatorProjectId();
  initializeApp({ projectId });
  const auth = getAuth();
  const db = getFirestore();
  const listed = await auth.listUsers();
  await Promise.all(listed.users.map((user) => auth.deleteUser(user.uid)));
  const accounts = [
    ["admin@targetbay.dev", "Bayiq-Admin-2027", "Asha Raman", "admin", true, []],
    ["finance@targetbay.dev", "Bayiq-Finance-2027", "Vikram Shah", "hr_finance", true, []],
    ["manager@targetbay.dev", "Bayiq-Manager-2027", "Meera Iyer", "product_manager", false, ["bayengage"]],
    ["viewer@targetbay.dev", "Bayiq-Viewer-2027", "Arjun Das", "viewer", true, []],
  ] as const;
  const users = [];
  for (const [email, password, displayName, role, companyAccess, productIds] of accounts) {
    const user = await auth.createUser({ email, password, displayName, emailVerified: true });
    users.push({ uid: user.uid, email, displayName, role, companyAccess, productIds: [...productIds] });
  }
  const adminId = users[0].uid;

  for (const name of ["products", "revenue", "expenses", "expense_lines", "employees", "employee_allocations", "infrastructure_costs", "infrastructure_lines", "financial_summaries", "expense_categories", "revenue_categories", "users", "settings"]) {
    await clearCollection(db, name);
  }

  const batchUsers = db.batch();
  for (const user of users) {
    batchUsers.set(db.collection("users").doc(user.uid), {
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      productIds: user.productIds,
      companyAccess: user.companyAccess,
      createdAt: NOW,
      updatedAt: NOW,
    });
  }
  batchUsers.set(db.collection("settings").doc("app"), {
    companyName: "TargetBay",
    defaultCurrency: "USD",
    financialYearStartMonth: 1,
    sampleData: true,
    seedInProgress: true,
  });
  const categories = [
    ["revenue_categories", "cat_subscriptions", "Subscriptions", 1],
    ["revenue_categories", "cat_services", "Services", 2],
    ["revenue_categories", "cat_usage", "Usage", 3],
    ["revenue_categories", "cat_adjustments", "Adjustments", 4],
    ["expense_categories", "cat_employee", "Employee Costs", 1],
    ["expense_categories", "cat_infrastructure", "Infrastructure", 2],
    ["expense_categories", "cat_operations", "Operations", 3],
    ["expense_categories", "cat_marketing", "Marketing", 4],
    ["expense_categories", "cat_tools", "Tools & SaaS", 5],
    ["expense_categories", "cat_legal", "Legal & Compliance", 6],
    ["expense_categories", "cat_travel", "Travel & Administration", 7],
    ["expense_categories", "cat_other", "Other Expenses", 8],
  ] as const;
  for (const [collectionName, id, name, sortOrder] of categories) {
    batchUsers.set(db.collection(collectionName).doc(id), { name, slug: id.replace("cat_", ""), sortOrder, active: true, createdAt: NOW });
  }
  for (const product of ILLUSTRATIVE_PRODUCTS) {
    batchUsers.set(db.collection("products").doc(product.productId), {
      name: product.name,
      code: product.code,
      description: product.description,
      status: "active",
      logoUrl: "",
      manager: "Product Management",
      launchDate: "2021-04-01",
      website: "https://www.targetbay.com",
      archived: false,
      illustrative: true,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: adminId,
    });
  }
  await batchUsers.commit();

  const pools = [
    { productId: "bayengage", total: 955_000, count: 24 },
    { productId: "bayreviews", total: 520_000, count: 12 },
    { productId: "bayrewards", total: 284_000, count: 8 },
    { productId: "inboxeagle", total: 362_000, count: 10 },
    { productId: "cuezoe", total: 279_000, count: 10 },
  ];
  const employees: { id: string; employmentStatus: "active" | "inactive"; monthlyCostMinor: number; allocations: Slice[] }[] = [
    {
      id: "emp-01",
      employmentStatus: "active",
      monthlyCostMinor: 500_000,
      allocations: prepareAllocation({
        amountMinor: 500_000,
        method: "percentage",
        rows: [
          { productId: "bayengage", percentBps: 5000 },
          { productId: "inboxeagle", percentBps: 3000 },
          { productId: "bayrewards", percentBps: 2000 },
        ],
      }),
    },
    {
      id: "emp-02",
      employmentStatus: "active",
      monthlyCostMinor: 300_000,
      allocations: prepareAllocation({
        amountMinor: 300_000,
        method: "percentage",
        rows: [
          { productId: "bayreviews", percentBps: 4000 },
          { productId: "cuezoe", percentBps: 3500 },
          { productId: "bayengage", percentBps: 2500 },
        ],
      }),
    },
  ];
  let cursor = 3;
  for (const pool of pools) {
    for (const amount of divide(pool.total, pool.count)) {
      const id = `emp-${String(cursor).padStart(2, "0")}`;
      employees.push({
        id,
        employmentStatus: "active",
        monthlyCostMinor: amount,
        allocations: prepareAllocation({ amountMinor: amount, method: "direct", rows: [{ productId: pool.productId }] }),
      });
      cursor += 1;
    }
  }
  employees.push(
    { id: "emp-67", employmentStatus: "inactive", monthlyCostMinor: 80_000, allocations: [] },
    { id: "emp-68", employmentStatus: "inactive", monthlyCostMinor: 80_000, allocations: [] },
  );
  if (employees.length !== 68) throw new Error(`Expected 68 employees, got ${employees.length}.`);
  const activeCost = employees.filter((employee) => employee.employmentStatus === "active").reduce((sum, employee) => sum + employee.monthlyCostMinor, 0);
  if (activeCost !== 3_200_000) throw new Error(`Employee cost ${activeCost}`);

  const periods = [...HISTORY.map(([period]) => period), "2026-12"];
  const ledgers = new Map<string, { revenues: RevenueDoc[]; expenses: ExpenseDoc[]; infrastructure: InfraDoc[]; allocations: typeof employees }>();

  function addHistorical(period: string, revenueTarget: number, expenseTarget: number) {
    const revenues: RevenueDoc[] = [];
    const revenueSlices = splitByBasisPoints(revenueTarget, SHARES);
    for (const slice of revenueSlices) {
      if (period === "2026-11" && slice.productId === "bayengage") {
        revenues.push(revenue(period, slice.productId, "cat_subscriptions", slice.amountMinor + 50_000, "rev"));
        revenues.push(revenue(period, slice.productId, "cat_adjustments", -50_000, "refund"));
      } else {
        const parts = splitByBasisPoints(slice.amountMinor, [
          { productId: "cat_subscriptions", percentBps: 9000 },
          { productId: "cat_services", percentBps: 1000 },
        ]);
        for (const part of parts) revenues.push(revenue(period, slice.productId, part.productId, part.amountMinor, part.productId));
      }
    }
    const legal = period === "2026-11" ? 80_000 : 0;
    const rest = expenseTarget - 3_200_000 - legal;
    const infraTotal = Math.floor((rest * 4200) / 10_000);
    const operating = rest - infraTotal;
    const expenses: ExpenseDoc[] = [];
    if (legal) {
      expenses.push({
        id: `exp-${period}-legal`,
        amountMinor: legal,
        categoryId: "cat_legal",
        status: "posted",
        allocations: [],
        name: "Illustrative unallocated compliance cost",
        vendor: "Sample Counsel",
        expenseType: "company",
        allocationMethod: "percentage",
      });
    }
    for (const part of splitByBasisPoints(operating, [
      { productId: "cat_operations", percentBps: 3363 },
      { productId: "cat_marketing", percentBps: 3139 },
      { productId: "cat_tools", percentBps: 2153 },
      { productId: "cat_other", percentBps: 1345 },
    ])) {
      expenses.push(sharedExpense(period, part.productId, part.amountMinor, SHARES));
    }
    const infrastructure: InfraDoc[] = splitByBasisPoints(infraTotal, [
      { productId: "aws", percentBps: 6200 },
      { productId: "firebase", percentBps: 1800 },
      { productId: "hosting", percentBps: 900 },
      { productId: "monitoring", percentBps: 500 },
      { productId: "email", percentBps: 400 },
      { productId: "other", percentBps: 200 },
    ]).map((part) => infra(period, part.productId, part.amountMinor, SHARES));
    ledgers.set(period, { revenues, expenses, infrastructure, allocations: employees });
  }

  for (const [period, revenueTarget, expenseTarget] of HISTORY) addHistorical(period, revenueTarget, expenseTarget);
  ledgers.set("2026-12", decemberLedger(employees));

  const writes: { path: string; data: Record<string, unknown> }[] = [];
  for (const [index, employee] of employees.entries()) {
    writes.push({
      path: `employees/${employee.id}`,
      data: {
        employeeCode: `TB-${String(index + 1).padStart(3, "0")}`,
        name: person(index),
        designation: employee.employmentStatus === "inactive" ? "Former Contractor" : ROLES[index % ROLES.length],
        team: TEAMS[index % TEAMS.length],
        employmentStatus: employee.employmentStatus,
        joiningDate: `2023-${String((index % 12) + 1).padStart(2, "0")}-15`,
        monthlyCostMinor: employee.monthlyCostMinor,
        currency: "USD",
        illustrative: true,
        createdAt: NOW,
        updatedAt: NOW,
        createdBy: adminId,
      },
    });
  }

  for (const period of periods) {
    const ledger = ledgers.get(period);
    if (!ledger) throw new Error(period);
    for (const item of ledger.revenues) {
      writes.push({
        path: `revenue/${item.id}`,
        data: {
          ...item,
          currency: "USD",
          transactionDate: `${period}-15`,
          financialPeriod: period,
          description: item.amountMinor < 0 ? "Illustrative refund. Not a live accounting entry." : "Illustrative recognized revenue. Not a live accounting entry.",
          referenceNumber: item.id.toUpperCase(),
          illustrative: true,
          createdBy: adminId,
          createdAt: NOW,
          updatedAt: NOW,
        },
      });
    }
    for (const item of ledger.expenses) writes.push(...expenseWrites(item, period, adminId));
    for (const item of ledger.infrastructure) writes.push(...infraWrites(item, period, adminId));
    for (const employee of ledger.allocations.filter((item) => item.employmentStatus === "active")) {
      writes.push({
        path: `employee_allocations/${employee.id}_${period}`,
        data: {
          employeeId: employee.id,
          financialPeriod: period,
          currency: "USD",
          monthlyCostMinor: employee.monthlyCostMinor,
          allocations: employee.allocations,
          allocationTotalMinor: employee.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
          illustrative: true,
          createdAt: NOW,
          updatedAt: NOW,
          createdBy: adminId,
        },
      });
    }
    const body = buildPeriodSummary(summaryInputFromPlain({
      financialPeriod: period,
      now: OPEN_MONTH,
      products: ILLUSTRATIVE_PRODUCTS.map((product) => ({ id: product.productId, status: "active", archived: false })),
      revenues: ledger.revenues,
      expenses: ledger.expenses,
      infrastructure: ledger.infrastructure,
      employeeAllocations: ledger.allocations.filter((employee) => employee.employmentStatus === "active").map((employee) => ({
        id: employee.id,
        employeeId: employee.id,
        monthlyCostMinor: employee.monthlyCostMinor,
        allocations: employee.allocations,
      })),
      employees: employees.map((employee) => ({ id: employee.id, employmentStatus: employee.employmentStatus, monthlyCostMinor: employee.monthlyCostMinor })),
    }));
    const expected = HISTORY.find((item) => item[0] === period);
    if (period === "2026-12") {
      const productMismatch = ILLUSTRATIVE_PRODUCTS.find((product) => {
        const figure = body.products.find((item) => item.productId === product.productId);
        return !figure || figure.revenueMinor !== product.revenueMinor || figure.expenseMinor !== productExpenseMinor(product);
      });
      if (productMismatch || body.revenueMinor !== 12_450_000 || body.expenseMinor !== 5_538_000 || body.netContributionMinor !== 6_912_000 || body.marginBps !== 5552 || body.expenseRatioBps !== 4448 || body.unallocatedExpenseMinor !== 0 || body.reconciliationWarnings.length || body.employeeCount !== 68) {
        throw new Error(`December sample failed: ${JSON.stringify({ revenue: body.revenueMinor, expense: body.expenseMinor, net: body.netContributionMinor, margin: body.marginBps, ratio: body.expenseRatioBps, unallocated: body.unallocatedExpenseMinor, warnings: body.reconciliationWarnings, employees: body.employeeCount, product: productMismatch?.productId })}`);
      }
    } else if (!expected || body.revenueMinor !== expected[1] || body.expenseMinor !== expected[2] || body.reconciliationWarnings.length) {
      throw new Error(`${period} sample failed: ${body.revenueMinor} ${body.expenseMinor} ${body.reconciliationWarnings.join("; ")}`);
    }
    const summary = { ...body, currency: "USD", financialPeriod: period, illustrative: true, updatedAt: NOW };
    writes.push({ path: `financial_summaries/${summaryDocId("USD", period, null)}`, data: { ...summary, scope: "company", productId: null } });
    for (const product of ILLUSTRATIVE_PRODUCTS) {
      writes.push({
        path: `financial_summaries/${summaryDocId("USD", period, product.productId)}`,
        data: { ...productView(body, product.productId), currency: "USD", financialPeriod: period, scope: "product", productId: product.productId, illustrative: true, updatedAt: NOW },
      });
    }
  }

  await db.collection("settings").doc("app").set({ seedInProgress: true }, { merge: true });
  for (let index = 0; index < writes.length; index += 400) {
    const batch = db.batch();
    for (const write of writes.slice(index, index + 400)) batch.set(db.doc(write.path), write.data);
    await batch.commit();
  }
  await db.collection("settings").doc("app").update({ seedInProgress: FieldValue.delete() });
  console.log(`Seeded illustrative BayIQ data (${writes.length} documents) into emulator project ${projectId} for ${users.map((user) => user.email).join(", ")}.`);
}

function revenue(period: string, productId: string, categoryId: string, amountMinor: number, suffix: string): RevenueDoc {
  return { id: `rev-${period}-${productId}-${suffix}`, productId, categoryId, amountMinor, status: "posted" };
}

function sharedExpense(period: string, categoryId: string, amountMinor: number, shares: { productId: string; percentBps: number }[]): ExpenseDoc {
  return {
    id: `exp-${period}-${categoryId}`,
    amountMinor,
    categoryId,
    status: "posted",
    allocations: splitByBasisPoints(amountMinor, shares),
    name: `Illustrative ${categoryId.replace("cat_", "")}`,
    vendor: "Sample Vendor",
    expenseType: "shared",
    allocationMethod: "percentage",
  };
}

function infra(period: string, category: string, amountMinor: number, shares: { productId: string; percentBps: number }[]): InfraDoc {
  return {
    id: `infra-${period}-${category}`,
    amountMinor,
    infraCategory: category,
    status: "posted",
    allocations: splitByBasisPoints(amountMinor, shares),
    name: `Illustrative ${category} cost`,
    vendor: category === "aws" ? "Amazon Web Services" : "Sample Provider",
    allocationMethod: "percentage",
  };
}

function expenseWrites(item: ExpenseDoc, period: string, adminId: string) {
  const lineIds = item.allocations.map((slice) => `${item.id}_${slice.productId}`);
  const parent = {
    path: `expenses/${item.id}`,
    data: {
      name: item.name,
      categoryId: item.categoryId,
      amountMinor: item.amountMinor,
      currency: "USD",
      transactionDate: `${period}-15`,
      financialPeriod: period,
      vendor: item.vendor,
      productId: item.allocations.length === 1 ? item.allocations[0].productId : null,
      productIds: item.allocations.map((slice) => slice.productId),
      description: "Illustrative expense. Not a live accounting entry.",
      expenseType: item.expenseType,
      allocationMethod: item.allocationMethod,
      allocations: item.allocations,
      allocationTotalMinor: item.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
      lineIds,
      notes: "",
      illustrative: true,
      createdBy: adminId,
      createdAt: NOW,
      updatedAt: NOW,
      status: "posted",
    },
  };
  const lines = item.allocations.map((slice) => ({
    path: `expense_lines/${item.id}_${slice.productId}`,
    data: {
      expenseId: item.id,
      productId: slice.productId,
      categoryId: item.categoryId,
      name: item.name,
      amountMinor: slice.amountMinor,
      totalAmountMinor: item.amountMinor,
      currency: "USD",
      transactionDate: `${period}-15`,
      financialPeriod: period,
      vendor: item.vendor,
      description: "Illustrative allocated expense.",
      illustrative: true,
      status: "posted" as const,
    },
  }));
  return [parent, ...lines];
}

function infraWrites(item: InfraDoc, period: string, adminId: string) {
  const lineIds = item.allocations.map((slice) => `${item.id}_${slice.productId}`);
  const parent = {
    path: `infrastructure_costs/${item.id}`,
    data: {
      name: item.name,
      infraCategory: item.infraCategory,
      amountMinor: item.amountMinor,
      currency: "USD",
      transactionDate: `${period}-15`,
      financialPeriod: period,
      vendor: item.vendor,
      description: "Illustrative infrastructure cost. Not a live cloud bill.",
      allocationMethod: item.allocationMethod,
      allocations: item.allocations,
      allocationTotalMinor: item.allocations.reduce((sum, slice) => sum + slice.amountMinor, 0),
      productIds: item.allocations.map((slice) => slice.productId),
      lineIds,
      notes: "Manual entry. AWS Cost Explorer is not connected.",
      illustrative: true,
      createdBy: adminId,
      createdAt: NOW,
      updatedAt: NOW,
      status: "posted",
    },
  };
  const lines = item.allocations.map((slice) => ({
    path: `infrastructure_lines/${item.id}_${slice.productId}`,
    data: {
      infrastructureId: item.id,
      productId: slice.productId,
      infraCategory: item.infraCategory,
      name: item.name,
      amountMinor: slice.amountMinor,
      totalAmountMinor: item.amountMinor,
      currency: "USD",
      transactionDate: `${period}-15`,
      financialPeriod: period,
      vendor: item.vendor,
      description: "Illustrative allocated infrastructure cost.",
      illustrative: true,
      status: "posted" as const,
    },
  }));
  return [parent, ...lines];
}

function decemberLedger(roster: { id: string; employmentStatus: "active" | "inactive"; monthlyCostMinor: number; allocations: Slice[] }[]) {
  const revenues: RevenueDoc[] = [];
  for (const product of ILLUSTRATIVE_PRODUCTS) {
    for (const part of splitByBasisPoints(product.revenueMinor, [
      { productId: "cat_subscriptions", percentBps: 9000 },
      { productId: "cat_services", percentBps: 1000 },
    ])) {
      revenues.push(revenue("2026-12", product.productId, part.productId, part.amountMinor, part.productId));
    }
  }
  const expenses: ExpenseDoc[] = (["operations", "marketing", "tools", "other"] as const).map((key) => {
    const amountMinor = ILLUSTRATIVE_PRODUCTS.reduce((sum, product) => sum + product[`${key}Minor`], 0);
    return {
      id: `exp-2026-12-cat_${key}`,
      amountMinor,
      categoryId: `cat_${key}`,
      status: "posted" as const,
      allocations: prepareAllocation({
        amountMinor,
        method: "manual",
        rows: ILLUSTRATIVE_PRODUCTS.map((product) => ({ productId: product.productId, amountMinor: product[`${key}Minor`] })),
      }),
      name: `Illustrative ${key}`,
      vendor: "Sample Vendor",
      expenseType: "shared" as const,
      allocationMethod: "manual",
    };
  });
  const infrastructure = ILLUSTRATIVE_INFRA.map((item) => ({
    id: `infra-2026-12-${item.id}`,
    amountMinor: item.amountMinor,
    infraCategory: item.category,
    status: "posted" as const,
    allocations: splitByBasisPoints(item.amountMinor, [...INFRA_SPLIT_BPS]),
    name: `Illustrative ${item.category} cost`,
    vendor: item.category === "aws" ? "Amazon Web Services" : "Sample Provider",
    allocationMethod: "percentage",
  }));
  return { revenues, expenses, infrastructure, allocations: roster };
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
