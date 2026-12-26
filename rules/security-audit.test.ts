import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { seedApprovedUsers } from "./seed-approved";

const hostPort = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const [host, portText] = hostPort.split(":");
const stamp = "2026-12-16T00:00:00.000Z";

function profile(role: string, productIds: string[], companyAccess: boolean, email = `${role}@targetbay.dev`) {
  return {
    email,
    displayName: role,
    role,
    productIds,
    companyAccess,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function revenue(productId: string, createdBy: string) {
  return {
    productId,
    categoryId: "subscriptions",
    amountMinor: 50_000,
    currency: "USD",
    transactionDate: "2026-12-05",
    financialPeriod: "2026-12",
    description: "Sale",
    referenceNumber: "",
    illustrative: false,
    createdBy,
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
  };
}

function expense(productId: string, createdBy: string) {
  return {
    name: "Tools",
    categoryId: "software",
    amountMinor: 25_000,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "Vendor",
    productId,
    productIds: [productId],
    description: "Monthly tools",
    expenseType: "direct",
    allocationMethod: "direct",
    allocations: [{ productId, percentBps: 10_000, amountMinor: 25_000 }],
    allocationTotalMinor: 25_000,
    lineIds: [`exp-${productId}_${productId}`],
    notes: "",
    illustrative: false,
    createdBy,
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
  };
}

function expenseLine(expenseId: string, productId: string) {
  return {
    expenseId,
    productId,
    categoryId: "software",
    name: "Tools",
    amountMinor: 25_000,
    totalAmountMinor: 25_000,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "Vendor",
    description: "Monthly tools",
    illustrative: false,
    status: "posted",
  };
}

function summary(scope: "company" | "product", productId: string | null) {
  return {
    revenueMinor: 50_000,
    expenseMinor: 25_000,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor: 0,
    aiCostMinor: 0,
    otherExpenseMinor: 25_000,
    unallocatedExpenseMinor: 0,
    netContributionMinor: 25_000,
    marginBps: 5_000,
    expenseRatioBps: 5_000,
    activeProductCount: 1,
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
    currency: "USD",
    financialPeriod: "2026-12",
    scope,
    productId,
    illustrative: false,
    updatedAt: stamp,
  };
}

describe("BayIQ security audit rules", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-audit",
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
      await setDoc(doc(db, "users", "admin"), profile("admin", [], true, "admin@targetbay.dev"));
      await setDoc(doc(db, "users", "finance"), profile("hr_finance", [], true, "finance@targetbay.dev"));
      await setDoc(doc(db, "users", "head"), profile("product_head", ["bayengage"], false, "head@targetbay.dev"));
      await setDoc(doc(db, "users", "viewer"), profile("viewer", ["bayengage"], false, "viewer@targetbay.dev"));
      await setDoc(doc(db, "users", "disabled"), { ...profile("admin", [], true, "disabled@targetbay.dev"), disabled: true });
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "finance", role: "hr_finance" },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "viewer", role: "viewer", productIds: ["bayengage"] },
        { uid: "disabled", role: "admin", status: "inactive" },
      ], stamp);
      await setDoc(doc(db, "products", "bayengage"), {
        name: "BayEngage",
        code: "ENGAGE",
        description: "Engage",
        status: "active",
        logoUrl: "",
        manager: "Head",
        launchDate: "",
        website: "",
        archived: false,
        illustrative: false,
        createdAt: stamp,
        updatedAt: stamp,
        createdBy: "admin",
      });
      await setDoc(doc(db, "products", "bayreviews"), {
        name: "BayReviews",
        code: "REVIEWS",
        description: "Reviews",
        status: "active",
        logoUrl: "",
        manager: "Other",
        launchDate: "",
        website: "",
        archived: false,
        illustrative: false,
        createdAt: stamp,
        updatedAt: stamp,
        createdBy: "admin",
      });
      await setDoc(doc(db, "revenue", "rev-engage"), revenue("bayengage", "admin"));
      await setDoc(doc(db, "revenue", "rev-reviews"), revenue("bayreviews", "admin"));
      await setDoc(doc(db, "expenses", "exp-engage"), expense("bayengage", "admin"));
      await setDoc(doc(db, "expenses", "exp-reviews"), expense("bayreviews", "admin"));
      await setDoc(doc(db, "expense_lines", "exp-engage_bayengage"), expenseLine("exp-engage", "bayengage"));
      await setDoc(doc(db, "expense_lines", "exp-reviews_bayreviews"), expenseLine("exp-reviews", "bayreviews"));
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
        allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 500_000 }],
        allocationTotalMinor: 500_000,
        illustrative: false,
        createdAt: stamp,
        updatedAt: stamp,
        createdBy: "admin",
      });
      await setDoc(doc(db, "common_employee_costs", "team-ops"), {
        teamId: "team-ops",
        financialPeriod: "2026-12",
        currency: "USD",
        name: "Team Ops",
        headcount: 4,
        unitCostMinor: 200_000,
        monthlyCostMinor: 200_000,
        allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 200_000 }],
        allocationTotalMinor: 200_000,
        productIds: ["bayengage"],
        illustrative: false,
        createdAt: stamp,
        updatedAt: stamp,
        createdBy: "admin",
      });
      await setDoc(doc(db, "employee_cost_lines", "emp-01_2026-12_bayengage"), {
        allocationId: "emp-01_2026-12",
        employeeId: "emp-01",
        productId: "bayengage",
        employeeCode: "TB-001",
        name: "Asha Raman",
        designation: "Engineer",
        team: "Engineering",
        employmentStatus: "active",
        financialPeriod: "2026-12",
        currency: "USD",
        amountMinor: 500_000,
        illustrative: false,
        status: "posted",
      });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_company"), summary("company", null));
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayengage"), summary("product", "bayengage"));
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayreviews"), summary("product", "bayreviews"));
      await setDoc(doc(db, "infrastructure_costs", "infra-01"), {
        name: "AWS",
        infraCategory: "aws",
        amountMinor: 14_000,
        currency: "USD",
        transactionDate: "2026-12-01",
        financialPeriod: "2026-12",
        vendor: "Amazon",
        description: "",
        allocationMethod: "equal",
        allocations: [
          { productId: "bayengage", percentBps: 5_000, amountMinor: 7_000 },
          { productId: "bayreviews", percentBps: 5_000, amountMinor: 7_000 },
        ],
        allocationTotalMinor: 14_000,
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
        amountMinor: 7_000,
        totalAmountMinor: 7_000,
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
        amountMinor: 7_000,
        totalAmountMinor: 7_000,
        currency: "USD",
        transactionDate: "2026-12-01",
        financialPeriod: "2026-12",
        vendor: "Amazon",
        description: "",
        illustrative: false,
        status: "posted",
      });
      await setDoc(doc(db, "settings", "app"), {
        companyName: "TargetBay",
        defaultCurrency: "USD",
        financialYearStartMonth: 1,
        sampleData: false,
        closedThroughPeriod: "2026-11",
      });
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: true }).firestore();
  }

  it("denies unauthenticated reads and writes", async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, "employees", "emp-01")));
    await assertFails(getDoc(doc(anon, "revenue", "rev-engage")));
    await assertFails(getDocs(collection(anon, "users")));
    await assertFails(setDoc(doc(anon, "revenue", "rev-anon"), revenue("bayengage", "anon")));
    await assertFails(setDoc(doc(anon, "users", "anon"), profile("admin", [], true)));
  });

  it("blocks product heads from unassigned products and salary registers", async () => {
    await assertSucceeds(getDoc(doc(db("head"), "revenue", "rev-engage")));
    await assertSucceeds(getDoc(doc(db("head"), "products", "bayengage")));
    await assertFails(getDoc(doc(db("head"), "revenue", "rev-reviews")));
    await assertFails(getDoc(doc(db("head"), "products", "bayreviews")));
    await assertFails(getDocs(collection(db("head"), "products")));
    await assertFails(getDoc(doc(db("head"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("head"), "employee_allocations", "emp-01_2026-12")));
    await assertFails(getDoc(doc(db("head"), "common_employee_costs", "team-ops")));
    await assertFails(getDoc(doc(db("head"), "financial_summaries", "USD_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("head"), "financial_summaries", "USD_2026-12_company")));
    await assertFails(getDoc(doc(db("head"), "infrastructure_costs", "infra-01")));
    await assertSucceeds(getDoc(doc(db("head"), "infrastructure_lines", "infra-01_bayengage")));
    await assertFails(getDoc(doc(db("head"), "infrastructure_lines", "infra-01_bayreviews")));
    await assertSucceeds(getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
  });

  it("keeps viewers read-only on assigned product records", async () => {
    await assertSucceeds(getDoc(doc(db("viewer"), "revenue", "rev-engage")));
    await assertFails(setDoc(doc(db("viewer"), "revenue", "rev-viewer"), revenue("bayengage", "viewer")));
    await assertFails(updateDoc(doc(db("viewer"), "revenue", "rev-engage"), { amountMinor: 1, updatedAt: stamp }));
    await assertFails(deleteDoc(doc(db("viewer"), "revenue", "rev-engage")));
    await assertFails(setDoc(doc(db("viewer"), "expenses", "exp-viewer"), expense("bayengage", "viewer")));
    await assertFails(setDoc(doc(db("viewer"), "expense_lines", "forged"), expenseLine("exp-engage", "bayengage")));
    await assertFails(setDoc(doc(db("viewer"), "employees", "emp-viewer"), { name: "Nope" }));
    await assertFails(setDoc(doc(db("viewer"), "common_employee_costs", "team-viewer"), { name: "Nope" }));
    await assertFails(deleteDoc(doc(db("viewer"), "expenses", "exp-engage")));
    await assertSucceeds(getDoc(doc(db("viewer"), "infrastructure_lines", "infra-01_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "infrastructure_lines", "infra-01_bayreviews")));
    await assertFails(getDoc(doc(db("viewer"), "infrastructure_costs", "infra-01")));
    await assertFails(setDoc(doc(db("viewer"), "infrastructure_lines", "infra-viewer"), {
      infrastructureId: "infra-01",
      productId: "bayengage",
      infraCategory: "aws",
      name: "AWS",
      amountMinor: 1,
      totalAmountMinor: 1,
      currency: "USD",
      transactionDate: "2026-12-01",
      financialPeriod: "2026-12",
      vendor: "",
      description: "",
      illustrative: false,
      status: "posted",
    }));
  });

  it("blocks role escalation and self-granted product access", async () => {
    await assertFails(updateDoc(doc(db("head"), "users", "head"), { role: "admin" }));
    await assertFails(updateDoc(doc(db("head"), "users", "head"), { productIds: ["bayengage", "bayreviews"] }));
    await assertFails(updateDoc(doc(db("head"), "users", "head"), { companyAccess: true }));
    await assertFails(updateDoc(doc(db("viewer"), "users", "viewer"), { role: "hr_finance" }));
    await assertFails(setDoc(doc(env.authenticatedContext("newbie", { email: "newbie@targetbay.com", email_verified: true }).firestore(), "users", "newbie"), profile("viewer", [], false, "newbie@targetbay.com")));
    await assertFails(setDoc(doc(db("viewer"), "users", "other"), profile("admin", [], true)));
    await assertFails(getDocs(collection(db("head"), "users")));
    await assertFails(updateDoc(doc(db("finance"), "users", "viewer"), { role: "admin" }));
    await assertFails(updateDoc(doc(db("admin"), "users", "viewer"), { role: "admin", productIds: ["bayengage", "bayreviews"] }));
    await assertFails(setDoc(doc(db("admin"), "managed_users", "new%40targetbay.dev"), { email: "new@targetbay.dev", role: "admin" }));
  });

  it("blocks product heads from forging lines, summaries, and cross-product writes", async () => {
    await assertFails(setDoc(doc(db("head"), "revenue", "rev-cross"), revenue("bayreviews", "head")));
    await assertFails(updateDoc(doc(db("head"), "revenue", "rev-reviews"), { ...revenue("bayreviews", "admin"), amountMinor: 1 }));
    await assertFails(setDoc(doc(db("head"), "expense_lines", "forged-line"), {
      ...expenseLine("exp-engage", "bayengage"),
      amountMinor: 9_999_999,
    }));
    await assertFails(setDoc(doc(db("head"), "expense_lines", "short-direct"), {
      ...expenseLine("exp-engage", "bayengage"),
      amountMinor: 1,
    }));
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", "head"), profile("product_head", ["bayengage", "bayreviews"], false, "head@targetbay.dev"));
      await setDoc(doc(context.firestore(), "expenses", "exp-shared"), {
        ...expense("bayengage", "admin"),
        expenseType: "shared",
        allocationMethod: "equal",
        productId: null,
        productIds: ["bayengage", "bayreviews"],
        amountMinor: 40_000,
        allocations: [
          { productId: "bayengage", percentBps: 5_000, amountMinor: 20_000 },
          { productId: "bayreviews", percentBps: 5_000, amountMinor: 20_000 },
        ],
        allocationTotalMinor: 40_000,
        lineIds: ["exp-shared_bayengage", "exp-shared_bayreviews"],
      });
    });
    await assertFails(setDoc(doc(db("head"), "expense_lines", "exp-shared_bayengage"), {
      ...expenseLine("exp-shared", "bayengage"),
      amountMinor: 40_000,
      totalAmountMinor: 40_000,
    }));
    await assertFails(setDoc(doc(db("head"), "expense_lines", "exp-shared_bayengage"), {
      ...expenseLine("exp-shared", "bayengage"),
      amountMinor: 20_000,
      totalAmountMinor: 40_000,
    }));
    await assertSucceeds(setDoc(doc(db("head"), "expense_lines", "exp-shared_bayengage"), {
      ...expenseLine("exp-shared", "bayengage"),
      amountMinor: 20_000,
      totalAmountMinor: 20_000,
    }));
    await assertFails(setDoc(doc(db("head"), "expense_lines", "void-forged"), {
      ...expenseLine("missing-expense", "bayengage"),
      status: "void",
    }));
    await assertFails(deleteDoc(doc(db("head"), "expense_lines", "exp-engage_bayengage")));
    await assertFails(setDoc(doc(db("head"), "financial_summaries", "USD_2026-12_bayengage"), {
      ...summary("product", "bayengage"),
      revenueMinor: 1,
    }));
    await assertFails(setDoc(doc(db("finance"), "financial_summaries", "USD_2026-12_company"), {
      ...summary("company", null),
      revenueMinor: 1,
    }));
    await assertFails(setDoc(doc(db("admin"), "expense_audit", "forged-audit"), {
      expenseId: "exp-engage",
      action: "create",
      actor: "admin",
      at: stamp,
      scope: "month",
      financialPeriod: "2026-12",
      productIds: ["bayengage"],
    }));
    await assertFails(setDoc(doc(db("head"), "employee_cost_lines", "forged-share"), {
      allocationId: "emp-01_2026-12",
      employeeId: "emp-01",
      productId: "bayengage",
      employeeCode: "TB-001",
      name: "Asha Raman",
      designation: "Engineer",
      team: "Engineering",
      employmentStatus: "active",
      financialPeriod: "2026-12",
      currency: "USD",
      amountMinor: 1,
      illustrative: false,
      status: "posted",
    }));
    await assertFails(setDoc(doc(db("head"), "common_employee_costs", "team-ops"), {
      teamId: "team-ops",
      financialPeriod: "2026-12",
      currency: "USD",
      name: "Hijacked",
      headcount: 1,
      unitCostMinor: 1,
      monthlyCostMinor: 1,
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 1 }],
      allocationTotalMinor: 1,
      productIds: ["bayengage"],
      illustrative: false,
      createdAt: stamp,
      updatedAt: stamp,
      createdBy: "head",
    }));
    await assertFails(deleteDoc(doc(db("head"), "revenue", "rev-engage")));
    await assertFails(deleteDoc(doc(db("head"), "employees", "emp-01")));
    await assertSucceeds(setDoc(doc(db("head"), "expenses", "exp-head-line"), expense("bayengage", "head")));
    await assertSucceeds(setDoc(doc(db("head"), "expense_lines", "exp-head-line_bayengage"), expenseLine("exp-head-line", "bayengage")));
    await assertSucceeds(updateDoc(doc(db("head"), "revenue", "rev-engage"), { ...revenue("bayengage", "admin"), amountMinor: 51_000 }));
    await assertSucceeds(updateDoc(doc(db("head"), "expenses", "exp-head-line"), { name: "Tools updated", updatedAt: stamp }));
    await assertSucceeds(updateDoc(doc(db("head"), "expense_lines", "exp-head-line_bayengage"), { name: "Tools updated" }));
    const headDb = db("head");
    const batch = writeBatch(headDb);
    batch.set(doc(headDb, "expenses", "exp-head-batch"), expense("bayengage", "head"));
    batch.set(doc(headDb, "expense_lines", "exp-head-batch_bayengage"), expenseLine("exp-head-batch", "bayengage"));
    await assertSucceeds(batch.commit());
  });

  it("lets finance and product heads add scoped expenses and infrastructure while viewers stay read-only", async () => {
    const infra = (productId: string, createdBy: string) => ({
      name: "Hosting",
      infraCategory: "hosting",
      amountMinor: 8_000,
      currency: "USD",
      transactionDate: "2026-12-04",
      financialPeriod: "2026-12",
      vendor: "Host",
      description: "",
      allocationMethod: "equal",
      allocations: [{ productId, percentBps: 10_000, amountMinor: 8_000 }],
      allocationTotalMinor: 8_000,
      productIds: [productId],
      lineIds: [`infra-${createdBy}_${productId}`],
      notes: "",
      illustrative: false,
      createdBy,
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    });
    const infraLine = (infrastructureId: string, productId: string) => ({
      infrastructureId,
      productId,
      infraCategory: "hosting",
      name: "Hosting",
      amountMinor: 8_000,
      totalAmountMinor: 8_000,
      currency: "USD",
      transactionDate: "2026-12-04",
      financialPeriod: "2026-12",
      vendor: "Host",
      description: "",
      illustrative: false,
      status: "posted",
    });

    await assertSucceeds(setDoc(doc(db("finance"), "expenses", "exp-finance"), expense("bayreviews", "finance")));
    await assertSucceeds(setDoc(doc(db("finance"), "expense_lines", "exp-finance_bayreviews"), expenseLine("exp-finance", "bayreviews")));
    await assertSucceeds(setDoc(doc(db("finance"), "expenses", "exp-finance"), { ...expense("bayreviews", "finance"), name: "Tools updated" }));
    await assertSucceeds(setDoc(doc(db("finance"), "infrastructure_costs", "infra-finance"), infra("bayreviews", "finance")));
    await assertSucceeds(setDoc(doc(db("finance"), "infrastructure_lines", "infra-finance_bayreviews"), infraLine("infra-finance", "bayreviews")));
    await assertSucceeds(setDoc(doc(db("finance"), "infrastructure_costs", "infra-finance"), { ...infra("bayreviews", "finance"), name: "Hosting updated" }));

    await assertSucceeds(setDoc(doc(db("head"), "expenses", "exp-head-scope"), expense("bayengage", "head")));
    await assertSucceeds(setDoc(doc(db("head"), "expenses", "exp-head-scope"), { ...expense("bayengage", "head"), name: "Tools updated" }));
    await assertFails(setDoc(doc(db("head"), "expenses", "exp-head-other"), expense("bayreviews", "head")));
    await assertFails(updateDoc(doc(db("head"), "expenses", "exp-reviews"), { name: "Nope", updatedAt: stamp }));

    const headDb = db("head");
    const batch = writeBatch(headDb);
    batch.set(doc(headDb, "infrastructure_costs", "infra-head"), infra("bayengage", "head"));
    batch.set(doc(headDb, "infrastructure_lines", "infra-head_bayengage"), infraLine("infra-head", "bayengage"));
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(db("head"), "infrastructure_costs", "infra-head")));
    await assertSucceeds(setDoc(doc(db("head"), "infrastructure_costs", "infra-head"), { ...infra("bayengage", "head"), name: "Hosting updated" }));
    await assertFails(getDoc(doc(db("head"), "infrastructure_costs", "infra-01")));
    await assertFails(updateDoc(doc(db("head"), "infrastructure_costs", "infra-01"), { name: "Nope", updatedAt: stamp }));
    await assertFails(setDoc(doc(db("head"), "infrastructure_costs", "infra-head-other"), infra("bayreviews", "head")));
    await assertFails(setDoc(doc(db("head"), "infrastructure_costs", "infra-head-open"), { ...infra("bayengage", "head"), allocations: [], allocationTotalMinor: 0, productIds: [], lineIds: [] }));

    await assertFails(setDoc(doc(db("viewer"), "expenses", "exp-viewer-scope"), expense("bayengage", "viewer")));
    await assertFails(updateDoc(doc(db("viewer"), "expenses", "exp-engage"), { name: "Nope", updatedAt: stamp }));
    await assertFails(setDoc(doc(db("viewer"), "infrastructure_costs", "infra-viewer"), infra("bayengage", "viewer")));
    await assertFails(updateDoc(doc(db("viewer"), "infrastructure_costs", "infra-01"), { name: "Nope", updatedAt: stamp }));
    await assertSucceeds(setDoc(doc(db("admin"), "infrastructure_costs", "infra-admin"), infra("bayreviews", "admin")));
    await assertSucceeds(updateDoc(doc(db("admin"), "expenses", "exp-engage"), { name: "Admin edit", updatedAt: stamp }));
  });

  it("lets admin and finance keep operational writes without opening them to other roles", async () => {
    await assertSucceeds(getDoc(doc(db("admin"), "employees", "emp-01")));
    await assertSucceeds(getDoc(doc(db("finance"), "common_employee_costs", "team-ops")));
    await assertSucceeds(setDoc(doc(db("finance"), "revenue", "rev-finance"), revenue("bayreviews", "finance")));
    await assertFails(setDoc(doc(db("finance"), "revenue", "rev-closed"), { ...revenue("bayreviews", "finance"), financialPeriod: "2026-11", transactionDate: "2026-11-05" }));
    await assertSucceeds(getDocs(collection(db("admin"), "products")));
    await assertSucceeds(setDoc(doc(db("admin"), "revenue", "rev-admin-closed"), { ...revenue("bayreviews", "admin"), financialPeriod: "2026-11", transactionDate: "2026-11-05" }));
    await assertFails(deleteDoc(doc(db("finance"), "revenue", "rev-engage")));
    await assertFails(deleteDoc(doc(db("finance"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(updateDoc(doc(db("finance"), "users", "head"), { role: "admin" }));
    await assertFails(setDoc(doc(db("head"), "settings", "app"), {
      companyName: "Hacked",
      defaultCurrency: "USD",
      financialYearStartMonth: 1,
      sampleData: false,
    }));
  });

  it("denies unverified accounts and salary-inference fields on share lines", async () => {
    const unverified = env.authenticatedContext("head", { email: "head@targetbay.dev", email_verified: false }).firestore();
    await assertFails(getDoc(doc(unverified, "revenue", "rev-engage")));
    await assertFails(getDoc(doc(unverified, "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(setDoc(doc(db("finance"), "employee_cost_lines", "emp-01_2026-12_bayengage"), {
      allocationId: "emp-01_2026-12",
      employeeId: "emp-01",
      productId: "bayengage",
      employeeCode: "TB-001",
      name: "Asha Raman",
      designation: "Engineer",
      team: "Engineering",
      employmentStatus: "active",
      financialPeriod: "2026-12",
      currency: "USD",
      amountMinor: 250_000,
      percentBps: 5_000,
      illustrative: false,
      status: "posted",
    }));
    await assertSucceeds(setDoc(doc(db("finance"), "employee_cost_lines", "emp-01_2026-12_bayengage"), {
      allocationId: "emp-01_2026-12",
      employeeId: "emp-01",
      productId: "bayengage",
      employeeCode: "TB-001",
      name: "Asha Raman",
      designation: "Engineer",
      team: "Engineering",
      employmentStatus: "active",
      financialPeriod: "2026-12",
      currency: "USD",
      amountMinor: 250_000,
      illustrative: false,
      status: "posted",
    }));
    const share = await getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayengage"));
    if (share.data()?.percentBps != null) throw new Error("Product-readable employee shares must not include allocation percentages.");
    if (share.data()?.amountMinor === 500_000) throw new Error("Product-readable employee shares must not include the full salary.");
  });

  it("denies disabled profiles and client writes to audit logs", async () => {
    await assertFails(getDoc(doc(db("disabled"), "revenue", "rev-engage")));
    await assertFails(getDoc(doc(db("disabled"), "employees", "emp-01")));
    await assertFails(setDoc(doc(db("admin"), "audit_logs", "log-1"), {
      action: "forged",
      at: stamp,
    }));
    await assertFails(getDocs(collection(db("head"), "audit_logs")));
    await assertFails(updateDoc(doc(db("admin"), "expense_audit", "missing"), { action: "tamper" }));
  });

  it("rejects weak product-head writes, allocation mismatches, and shared-bill totals on lines", async () => {
    await assertFails(setDoc(doc(db("head"), "expenses", "weak-head"), {
      ...expense("bayengage", "head"),
      name: "X".repeat(200),
    }));
    await assertFails(setDoc(doc(db("head"), "expenses", "mismatch-head"), {
      ...expense("bayengage", "head"),
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 1 }],
    }));
    await assertFails(setDoc(doc(db("admin"), "expenses", "mismatch-admin"), {
      ...expense("bayengage", "admin"),
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 1 }],
    }));
    await assertFails(setDoc(doc(db("admin"), "expenses", "shared-sum-mismatch"), {
      ...expense("bayengage", "admin"),
      expenseType: "shared",
      allocationMethod: "equal",
      productId: null,
      productIds: ["bayengage", "bayreviews"],
      amountMinor: 40_000,
      allocations: [
        { productId: "bayengage", percentBps: 5_000, amountMinor: 10_000 },
        { productId: "bayreviews", percentBps: 5_000, amountMinor: 10_000 },
      ],
      allocationTotalMinor: 40_000,
    }));
    await assertSucceeds(setDoc(doc(db("head"), "infrastructure_costs", "infra-head-secure"), {
      name: "Owned hosting",
      infraCategory: "hosting",
      amountMinor: 8_000,
      currency: "USD",
      transactionDate: "2026-12-04",
      financialPeriod: "2026-12",
      vendor: "Host",
      description: "",
      allocationMethod: "equal",
      allocations: [{ productId: "bayengage", percentBps: 10_000, amountMinor: 8_000 }],
      allocationTotalMinor: 8_000,
      productIds: ["bayengage"],
      lineIds: ["infra-head-secure_bayengage"],
      notes: "",
      illustrative: false,
      createdBy: "head",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertFails(setDoc(doc(db("head"), "infrastructure_lines", "infra-head-secure_bayengage"), {
      infrastructureId: "infra-head-secure",
      productId: "bayengage",
      infraCategory: "hosting",
      name: "Owned hosting",
      amountMinor: 1,
      totalAmountMinor: 1,
      currency: "USD",
      transactionDate: "2026-12-04",
      financialPeriod: "2026-12",
      vendor: "Host",
      description: "",
      illustrative: false,
      status: "posted",
    }));
    const engageLine = await getDoc(doc(db("head"), "infrastructure_lines", "infra-01_bayengage"));
    if (engageLine.data()?.totalAmountMinor !== engageLine.data()?.amountMinor) {
      throw new Error("Product-readable infrastructure lines must not expose the full shared bill.");
    }
  });
});
