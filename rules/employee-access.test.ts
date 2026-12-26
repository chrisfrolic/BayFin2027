import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { seedApprovedUsers } from "./seed-approved";

const hostPort = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const [host, portText] = hostPort.split(":");
const stamp = "2026-12-16T00:00:00.000Z";

function profile(role: string, productIds: string[], companyAccess: boolean) {
  return {
    email: `${role}@targetbay.dev`,
    displayName: role,
    role,
    productIds,
    companyAccess,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function share(productId: string, amountMinor: number) {
  return {
    allocationId: "emp-01_2026-12",
    employeeId: "emp-01",
    productId,
    employeeCode: "TB-001",
    name: "Asha Raman",
    designation: "Engineer",
    team: "Engineering",
    employmentStatus: "active",
    financialPeriod: "2026-12",
    currency: "USD",
    amountMinor,
    illustrative: false,
    status: "posted",
  };
}

describe("product employee cost access", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027",
      firestore: {
        rules: readFileSync(resolve("firestore.rules"), "utf8"),
        host,
        port: Number(portText),
      },
    });
  });

  afterAll(async () => {
    await env.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "users", "admin"), profile("admin", [], true));
      await setDoc(doc(db, "users", "finance"), profile("hr_finance", [], true));
      await setDoc(doc(db, "users", "engage"), profile("product_manager", ["bayengage"], false));
      await setDoc(doc(db, "users", "head"), profile("product_head", ["bayengage"], false));
      await setDoc(doc(db, "users", "reviews"), profile("product_manager", ["bayreviews"], false));
      await setDoc(doc(db, "users", "viewer"), profile("viewer", [], true));
      await setDoc(doc(db, "users", "assigned"), profile("viewer", ["bayengage"], false));
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "finance", role: "hr_finance" },
        { uid: "engage", role: "product_manager", productIds: ["bayengage"] },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "reviews", role: "product_manager", productIds: ["bayreviews"] },
        { uid: "viewer", role: "viewer" },
        { uid: "assigned", role: "viewer", productIds: ["bayengage"] },
      ], stamp);
      await setDoc(doc(db, "employees", "emp-01"), {
        employeeCode: "TB-001",
        name: "Asha Raman",
        designation: "Engineer",
        team: "Engineering",
        employmentStatus: "active",
        joiningDate: "2023-01-15",
        monthlyCostMinor: 500_000,
        currency: "USD",
        illustrative: false,
        createdAt: stamp,
        updatedAt: stamp,
        createdBy: "admin",
      });
      await setDoc(doc(db, "employee_allocations", "emp-01_2026-12"), {
        employeeId: "emp-01",
        financialPeriod: "2026-12",
        currency: "USD",
        monthlyCostMinor: 500_000,
        allocations: [
          { productId: "bayengage", percentBps: 5000, amountMinor: 250_000 },
          { productId: "bayreviews", percentBps: 5000, amountMinor: 250_000 },
        ],
        allocationTotalMinor: 500_000,
        illustrative: false,
        createdAt: stamp,
        updatedAt: stamp,
        createdBy: "admin",
      });
      await setDoc(doc(db, "employee_cost_lines", "emp-01_2026-12_bayengage"), share("bayengage", 250_000));
      await setDoc(doc(db, "employee_cost_lines", "emp-01_2026-12_bayreviews"), share("bayreviews", 250_000));
      await setDoc(doc(db, "infrastructure_costs", "infra-01"), {
        name: "AWS",
        infraCategory: "aws",
        amountMinor: 10_000,
        currency: "USD",
        transactionDate: "2026-12-01",
        financialPeriod: "2026-12",
        vendor: "Amazon",
        description: "",
        allocationMethod: "equal",
        allocations: [
          { productId: "bayengage", percentBps: 5_000, amountMinor: 5_000 },
          { productId: "bayreviews", percentBps: 5_000, amountMinor: 5_000 },
        ],
        allocationTotalMinor: 10_000,
        productIds: ["bayengage", "bayreviews"],
        lineIds: ["infra-01_bayengage", "infra-01_bayreviews"],
        notes: "",
        illustrative: false,
        createdBy: "admin",
        createdAt: stamp,
        updatedAt: stamp,
        status: "posted",
      });
      await setDoc(doc(db, "infrastructure_lines", "infra-01_bayengage"), {
        infrastructureId: "infra-01",
        productId: "bayengage",
        infraCategory: "aws",
        name: "AWS",
        amountMinor: 5_000,
        totalAmountMinor: 5_000,
        currency: "USD",
        transactionDate: "2026-12-01",
        financialPeriod: "2026-12",
        vendor: "Amazon",
        description: "",
        illustrative: false,
        status: "posted",
      });
      await setDoc(doc(db, "infrastructure_lines", "infra-01_bayreviews"), {
        infrastructureId: "infra-01",
        productId: "bayreviews",
        infraCategory: "aws",
        name: "AWS",
        amountMinor: 5_000,
        totalAmountMinor: 5_000,
        currency: "USD",
        transactionDate: "2026-12-01",
        financialPeriod: "2026-12",
        vendor: "Amazon",
        description: "",
        illustrative: false,
        status: "posted",
      });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_company"), { scope: "company", productId: null, employeeCostMinor: 500_000, totalEmployeeCostMinor: 500_000 });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayengage"), { scope: "product", productId: "bayengage", employeeCostMinor: 250_000, allocatedEmployeeCostMinor: 250_000 });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayreviews"), { scope: "product", productId: "bayreviews", employeeCostMinor: 250_000, allocatedEmployeeCostMinor: 250_000 });
      await setDoc(doc(db, "revenue", "rev-reviews"), {
        productId: "bayreviews",
        categoryId: "subscriptions",
        amountMinor: 50_000,
        currency: "USD",
        transactionDate: "2026-12-05",
        financialPeriod: "2026-12",
        description: "Reviews sale",
        referenceNumber: "",
        illustrative: false,
        createdBy: "admin",
        createdAt: stamp,
        updatedAt: stamp,
        status: "posted",
      });
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: true }).firestore();
  }

  it("lets a product team read only its own product shares and summary", async () => {
    const ownShare = await assertSucceeds(getDoc(doc(db("engage"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    expect(ownShare.data()?.amountMinor).toBe(250_000);
    expect(ownShare.data()?.percentBps).toBeUndefined();
    expect(ownShare.data()?.monthlyCostMinor).toBeUndefined();
    await assertFails(getDoc(doc(db("engage"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("engage"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("engage"), "employee_allocations", "emp-01_2026-12")));
    const ownShares = await assertSucceeds(getDocs(query(collection(db("engage"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayengage"))));
    expect(ownShares.docs).toHaveLength(1);
    await assertFails(getDocs(query(collection(db("engage"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayreviews"))));
    const engageSummary = await assertSucceeds(getDoc(doc(db("engage"), "financial_summaries", "USD_2026-12_bayengage")));
    expect(engageSummary.data()?.employeeCostMinor).toBe(250_000);
    await assertFails(getDoc(doc(db("engage"), "financial_summaries", "USD_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("engage"), "financial_summaries", "USD_2026-12_company")));
    await assertFails(getDocs(collection(db("engage"), "employees")));
    await assertFails(getDocs(collection(db("engage"), "employee_allocations")));
    await assertFails(getDocs(collection(db("engage"), "infrastructure_costs")));
    await assertFails(getDocs(collection(db("engage"), "infrastructure_lines")));
    const engageInfra = await assertSucceeds(getDoc(doc(db("engage"), "infrastructure_lines", "infra-01_bayengage")));
    expect(engageInfra.data()?.amountMinor).toBe(5_000);
    await assertFails(getDoc(doc(db("engage"), "infrastructure_lines", "infra-01_bayreviews")));
    await assertFails(getDoc(doc(db("engage"), "infrastructure_costs", "infra-01")));
    await assertSucceeds(getDocs(query(collection(db("engage"), "infrastructure_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayengage"))));
    await assertFails(getDocs(query(collection(db("engage"), "infrastructure_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayreviews"))));
    await assertFails(getDocs(collection(db("head"), "employees")));
    await assertFails(getDocs(collection(db("head"), "employee_allocations")));
    await assertFails(getDocs(collection(db("head"), "employee_cost_lines")));
    await assertSucceeds(getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDocs(collection(db("head"), "infrastructure_costs")));
    await assertFails(getDocs(collection(db("head"), "infrastructure_lines")));
    await assertSucceeds(getDoc(doc(db("head"), "infrastructure_lines", "infra-01_bayengage")));
    await assertFails(getDoc(doc(db("head"), "infrastructure_lines", "infra-01_bayreviews")));
    await assertFails(getDoc(doc(db("head"), "infrastructure_costs", "infra-01")));
    await assertSucceeds(getDoc(doc(db("head"), "financial_summaries", "USD_2026-12_bayengage")));
  });

  it("keeps the other product team on its own product shares and summary", async () => {
    const ownShare = await assertSucceeds(getDoc(doc(db("reviews"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    expect(ownShare.data()?.amountMinor).toBe(250_000);
    await assertFails(getDoc(doc(db("reviews"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("reviews"), "financial_summaries", "USD_2026-12_bayengage")));
    const ownSummary = await assertSucceeds(getDoc(doc(db("reviews"), "financial_summaries", "USD_2026-12_bayreviews")));
    expect(ownSummary.data()?.employeeCostMinor).toBe(250_000);
    expect(ownSummary.data()?.totalEmployeeCostMinor).toBeUndefined();
    await assertFails(getDoc(doc(db("reviews"), "financial_summaries", "USD_2026-12_company")));
  });

  it("gives admin and hr finance the full salary register", async () => {
    const employee = await assertSucceeds(getDoc(doc(db("admin"), "employees", "emp-01")));
    expect(employee.data()?.monthlyCostMinor).toBe(500_000);
    await assertSucceeds(getDoc(doc(db("admin"), "employee_allocations", "emp-01_2026-12")));
    await assertSucceeds(getDoc(doc(db("admin"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertSucceeds(getDoc(doc(db("admin"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertSucceeds(getDoc(doc(db("admin"), "financial_summaries", "USD_2026-12_company")));
    await assertSucceeds(getDocs(collection(db("admin"), "infrastructure_costs")));
    await assertSucceeds(getDocs(collection(db("admin"), "infrastructure_lines")));
    const financeEmployee = await assertSucceeds(getDoc(doc(db("finance"), "employees", "emp-01")));
    expect(financeEmployee.data()?.monthlyCostMinor).toBe(500_000);
    await assertSucceeds(getDocs(query(collection(db("finance"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"))));
    await assertSucceeds(getDocs(collection(db("finance"), "infrastructure_costs")));
    await assertSucceeds(getDocs(collection(db("finance"), "infrastructure_lines")));
  });

  it("lets viewers read assigned product totals without named employee shares", async () => {
    await assertFails(getDoc(doc(db("viewer"), "financial_summaries", "USD_2026-12_company")));
    await assertFails(getDoc(doc(db("viewer"), "financial_summaries", "USD_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("viewer"), "employee_allocations", "emp-01_2026-12")));
    await assertFails(getDoc(doc(db("viewer"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDocs(collection(db("viewer"), "infrastructure_costs")));
    await assertFails(getDoc(doc(db("viewer"), "infrastructure_lines", "infra-01_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "infrastructure_lines", "infra-01_bayreviews")));
    await assertFails(getDoc(doc(db("assigned"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("assigned"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("assigned"), "employees", "emp-01")));
    await assertFails(getDocs(collection(db("assigned"), "employee_cost_lines")));
    await assertSucceeds(getDoc(doc(db("assigned"), "financial_summaries", "USD_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("assigned"), "financial_summaries", "USD_2026-12_company")));
    await assertSucceeds(getDoc(doc(db("assigned"), "infrastructure_lines", "infra-01_bayengage")));
    await assertFails(getDoc(doc(db("assigned"), "infrastructure_lines", "infra-01_bayreviews")));
    await assertFails(getDoc(doc(db("assigned"), "infrastructure_costs", "infra-01")));
    await assertFails(getDocs(collection(db("assigned"), "infrastructure_lines")));
    await assertFails(setDoc(doc(db("assigned"), "infrastructure_lines", "forged-infra"), {
      infrastructureId: "infra-01",
      productId: "bayengage",
      infraCategory: "aws",
      name: "AWS",
      amountMinor: 1,
      totalAmountMinor: 1,
      currency: "USD",
      transactionDate: "2026-12-01",
      financialPeriod: "2026-12",
      vendor: "Amazon",
      description: "",
      illustrative: false,
      status: "posted",
    }));
    await assertSucceeds(setDoc(doc(db("head"), "infrastructure_costs", "infra-head"), {
      name: "Owned hosting",
      infraCategory: "hosting",
      amountMinor: 1,
      currency: "USD",
      transactionDate: "2026-12-01",
      financialPeriod: "2026-12",
      vendor: "",
      description: "",
      allocationMethod: "equal",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 1 }],
      allocationTotalMinor: 1,
      productIds: ["bayengage"],
      lineIds: ["infra-head_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "head",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertFails(setDoc(doc(db("head"), "infrastructure_costs", "infra-cross"), {
      name: "Other product",
      infraCategory: "hosting",
      amountMinor: 1,
      currency: "USD",
      transactionDate: "2026-12-01",
      financialPeriod: "2026-12",
      vendor: "",
      description: "",
      allocationMethod: "equal",
      allocations: [{ productId: "bayreviews", percentBps: 10_000, amountMinor: 1 }],
      allocationTotalMinor: 1,
      productIds: ["bayreviews"],
      lineIds: ["infra-cross_bayreviews"],
      notes: "",
      illustrative: false,
      createdBy: "head",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
  });

  it("blocks product assignment changes, cross-team writes, and salary fields on shares", async () => {
    await assertFails(updateDoc(doc(db("engage"), "users", "engage"), { role: "admin" }));
    await assertFails(updateDoc(doc(db("engage"), "users", "engage"), { productIds: ["bayengage", "bayreviews"] }));
    await assertFails(updateDoc(doc(db("engage"), "users", "engage"), { companyAccess: true }));
    await assertFails(setDoc(doc(db("engage"), "employee_cost_lines", "forged"), share("bayreviews", 250_000)));
    await assertFails(setDoc(doc(db("engage"), "employees", "emp-02"), { name: "Forged" }));
    await assertFails(setDoc(doc(db("engage"), "revenue", "rev-forged"), { productId: "bayengage", amountMinor: 1000 }));
    await assertFails(setDoc(doc(db("engage"), "expenses", "exp-forged"), { name: "Forged", amountMinor: 1000 }));
    const importedRevenue = {
      productId: "bayengage",
      categoryId: "subscriptions",
      amountMinor: 120_000,
      currency: "USD",
      transactionDate: "2026-12-05",
      financialPeriod: "2026-12",
      description: "Imported subscription",
      referenceNumber: "INV-1001",
      illustrative: false,
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    };
    await assertFails(setDoc(doc(db("viewer"), "revenue", "rev-viewer"), { ...importedRevenue, createdBy: "viewer" }));
    await assertSucceeds(setDoc(doc(db("engage"), "revenue", "rev-engage"), { ...importedRevenue, createdBy: "engage" }));
    await assertFails(setDoc(doc(db("engage"), "revenue", "rev-engage-other"), { ...importedRevenue, productId: "bayreviews", createdBy: "engage" }));
    await assertFails(getDoc(doc(db("engage"), "revenue", "rev-reviews")));
    await assertFails(setDoc(doc(db("viewer"), "expenses", "exp-viewer"), {
      name: "Imported tools",
      categoryId: "software",
      amountMinor: 25_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Monthly tools",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 25_000 }],
      allocationTotalMinor: 25_000,
      lineIds: ["exp-viewer_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "viewer",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertSucceeds(setDoc(doc(db("admin"), "revenue", "rev-01"), { ...importedRevenue, createdBy: "admin" }));
    await assertSucceeds(setDoc(doc(db("admin"), "expenses", "exp-legacy"), {
      name: "Legacy tools",
      categoryId: "software",
      amountMinor: 25_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Existing record",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 25_000 }],
      allocationTotalMinor: 25_000,
      lineIds: ["exp-legacy_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "admin",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertSucceeds(setDoc(doc(db("admin"), "expenses", "exp-recurring"), {
      name: "Recurring tools",
      categoryId: "software",
      amountMinor: 25_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Monthly tools",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 25_000 }],
      allocationTotalMinor: 25_000,
      lineIds: ["exp-recurring_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "admin",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
      costType: "recurring",
      recurrenceStartMonth: "2026-12",
      recurrenceEndDate: "",
      recurrenceStatus: "active",
      recurringSourceId: "",
      monthOverride: false,
    }));
    await assertSucceeds(setDoc(doc(db("engage"), "expenses", "exp-head-recurring"), {
      name: "Head tools",
      categoryId: "software",
      amountMinor: 12_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Assigned recurring",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 12_000 }],
      allocationTotalMinor: 12_000,
      lineIds: ["exp-head-recurring_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "engage",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
      costType: "recurring",
      recurrenceStartMonth: "2026-12",
      recurrenceEndDate: "2027-03-31",
      recurrenceStatus: "active",
      recurringSourceId: "",
      monthOverride: false,
    }));
    await assertFails(setDoc(doc(db("viewer"), "expenses", "exp-viewer-recurring"), {
      name: "Viewer tools",
      categoryId: "software",
      amountMinor: 12_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Blocked",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 12_000 }],
      allocationTotalMinor: 12_000,
      lineIds: ["exp-viewer-recurring_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "viewer",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
      costType: "recurring",
    }));
    await assertSucceeds(setDoc(doc(db("engage"), "expenses", "exp-engage"), {
      name: "Imported tools",
      categoryId: "software",
      amountMinor: 25_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Monthly tools",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 25_000 }],
      allocationTotalMinor: 25_000,
      lineIds: ["exp-engage_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "engage",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertFails(setDoc(doc(db("engage"), "expenses", "exp-shared"), {
      name: "Shared tools",
      categoryId: "software",
      amountMinor: 25_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: null,
      productIds: ["bayengage", "bayreviews"],
      description: "Shared",
      expenseType: "shared",
      allocationMethod: "equal",
      allocations: [
        { productId: "bayengage", percentBps: 5_000, amountMinor: 12_500 },
        { productId: "bayreviews", percentBps: 5_000, amountMinor: 12_500 },
      ],
      allocationTotalMinor: 25_000,
      lineIds: ["exp-shared_bayengage", "exp-shared_bayreviews"],
      notes: "",
      illustrative: false,
      createdBy: "engage",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertSucceeds(setDoc(doc(db("finance"), "expenses", "exp-01"), {
      name: "Imported tools",
      categoryId: "software",
      amountMinor: 25_000,
      currency: "USD",
      transactionDate: "2026-12-08",
      financialPeriod: "2026-12",
      vendor: "Example Vendor",
      productId: "bayengage",
      productIds: ["bayengage"],
      description: "Monthly tools",
      expenseType: "direct",
      allocationMethod: "direct",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 25_000 }],
      allocationTotalMinor: 25_000,
      lineIds: ["exp-01_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "finance",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertSucceeds(setDoc(doc(db("admin"), "employees", "emp-blank"), {
      employeeCode: "",
      name: "Asha Raman",
      designation: "",
      team: "Engineering",
      employmentStatus: "active",
      joiningDate: "",
      monthlyCostMinor: 500_000,
      currency: "USD",
      illustrative: false,
      createdAt: stamp,
      updatedAt: stamp,
      createdBy: "admin",
    }));
    await assertFails(setDoc(doc(db("admin"), "employee_cost_lines", "with-salary"), { ...share("bayengage", 250_000), monthlyCostMinor: 500_000 }));
    await assertSucceeds(setDoc(doc(db("admin"), "employee_cost_lines", "emp-01_2026-12_bayengage"), share("bayengage", 250_000)));
    const adminShares = await assertSucceeds(getDocs(query(collection(db("admin"), "employee_cost_lines"), where("employeeId", "==", "emp-01"))));
    expect(adminShares.docs).toHaveLength(2);
    await assertFails(getDocs(query(collection(db("engage"), "employee_cost_lines"), where("employeeId", "==", "emp-01"))));
    await assertSucceeds(getDocs(query(collection(db("engage"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayengage"))));
  });

  it("keeps common employee costs with admin and hr finance", async () => {
    const common = {
      financialPeriod: "2026-12",
      currency: "USD",
      name: "Support Team",
      headcount: 4,
      unitCostMinor: 200_000,
      monthlyCostMinor: 200_000,
      allocations: [
        { productId: "bayengage", percentBps: 3_000, amountMinor: 60_000 },
        { productId: "bayrewards", percentBps: 2_000, amountMinor: 40_000 },
        { productId: "inboxeagle", percentBps: 3_000, amountMinor: 60_000 },
        { productId: "bayreviews", percentBps: 2_000, amountMinor: 40_000 },
      ],
      allocationTotalMinor: 200_000,
      productIds: ["bayengage", "bayrewards", "inboxeagle", "bayreviews"],
      illustrative: false,
      createdAt: stamp,
      updatedAt: stamp,
      createdBy: "admin",
    };
    await assertSucceeds(setDoc(doc(db("admin"), "common_employee_costs", "USD_2026-12"), common));
    await assertSucceeds(getDoc(doc(db("admin"), "common_employee_costs", "USD_2026-12")));
    await assertSucceeds(getDoc(doc(db("finance"), "common_employee_costs", "USD_2026-12")));
    await assertFails(getDoc(doc(db("engage"), "common_employee_costs", "USD_2026-12")));
    await assertFails(getDoc(doc(db("assigned"), "common_employee_costs", "USD_2026-12")));
    await assertFails(setDoc(doc(db("engage"), "common_employee_costs", "USD_2026-12"), { ...common, createdBy: "engage" }));
    await assertFails(setDoc(doc(db("admin"), "common_employee_costs", "USD_2026-11"), { ...common, financialPeriod: "2026-11", headcount: 0, monthlyCostMinor: 0, allocationTotalMinor: 0 }));
    await assertFails(setDoc(doc(db("admin"), "common_employee_costs", "USD_2026-10"), { ...common, financialPeriod: "2026-10", allocationTotalMinor: 150_000 }));
    await assertFails(setDoc(doc(db("admin"), "common_employee_costs", "USD_2026-07"), { ...common, financialPeriod: "2026-07", monthlyCostMinor: 800_000, unitCostMinor: 200_000, allocationTotalMinor: 800_000 }));
    await assertFails(setDoc(doc(db("admin"), "common_employee_costs", "USD_2026-08"), { ...common, financialPeriod: "2026-08", name: "" }));
    await assertSucceeds(setDoc(doc(db("finance"), "common_employee_costs", "USD_2026-09"), { ...common, financialPeriod: "2026-09", createdBy: "finance" }));
    await assertSucceeds(setDoc(doc(db("admin"), "common_employee_costs", "team-ops"), { ...common, teamId: "team-ops", name: "Team Ops" }));
    await assertSucceeds(setDoc(doc(db("admin"), "common_employee_costs", "team-deliverability"), { ...common, teamId: "team-deliverability", name: "Team Deliverability", monthlyCostMinor: 211_500, unitCostMinor: 211_500, allocationTotalMinor: 211_500, allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 211_500 }], productIds: ["bayengage"] }));
    await assertSucceeds(getDoc(doc(db("admin"), "common_employee_costs", "team-ops")));
    await assertSucceeds(getDoc(doc(db("admin"), "common_employee_costs", "team-deliverability")));
  });

  it("rejects common headcount on product-readable employee cost shares", async () => {
    const commonShare = {
      ...share("bayengage", 60_000),
      allocationId: "team-ops",
      employeeId: "team-ops",
      employeeCode: "",
      name: "Team Ops",
      team: "Common",
      designation: "",
    };
    await assertFails(setDoc(doc(db("finance"), "employee_cost_lines", "team-ops_bayengage"), { ...commonShare, designation: "4 employees" }));
    await assertSucceeds(setDoc(doc(db("finance"), "employee_cost_lines", "team-ops_bayengage"), commonShare));
    const visible = await assertSucceeds(getDoc(doc(db("engage"), "employee_cost_lines", "team-ops_bayengage")));
    expect(visible.data()?.designation).toBe("");
    expect(visible.data()?.name).toBe("Team Ops");
    expect(visible.data()?.amountMinor).toBe(60_000);
  });
});
