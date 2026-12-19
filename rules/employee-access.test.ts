import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";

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
    percentBps: 5_000,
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
      await setDoc(doc(db, "users", "reviews"), profile("product_manager", ["bayreviews"], false));
      await setDoc(doc(db, "users", "viewer"), profile("viewer", [], true));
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
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_company"), { scope: "company", productId: null });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayengage"), { scope: "product", productId: "bayengage" });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayreviews"), { scope: "product", productId: "bayreviews" });
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid).firestore();
  }

  it("lets a product team read only its own cost share", async () => {
    const own = await assertSucceeds(getDoc(doc(db("engage"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    expect(own.data()?.amountMinor).toBe(250_000);
    expect(own.data()?.monthlyCostMinor).toBeUndefined();
    expect(own.data()?.percentBps).toBe(5_000);
    await assertFails(getDoc(doc(db("engage"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("engage"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("engage"), "employee_allocations", "emp-01_2026-12")));

    const listed = await assertSucceeds(
      getDocs(query(collection(db("engage"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayengage"))),
    );
    expect(listed.docs.map((item) => item.data().productId)).toEqual(["bayengage"]);
    expect(listed.docs.every((item) => item.data().amountMinor === 250_000)).toBe(true);

    await assertFails(getDocs(query(collection(db("engage"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"), where("productId", "==", "bayreviews"))));
    await assertFails(getDocs(query(collection(db("engage"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"))));
    await assertFails(getDocs(collection(db("engage"), "employees")));
    await assertFails(getDocs(collection(db("engage"), "employee_allocations")));
  });

  it("keeps the other product team on its own shares", async () => {
    const own = await assertSucceeds(getDoc(doc(db("reviews"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    expect(own.data()?.amountMinor).toBe(250_000);
    await assertFails(getDoc(doc(db("reviews"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("reviews"), "financial_summaries", "USD_2026-12_bayengage")));
    await assertSucceeds(getDoc(doc(db("reviews"), "financial_summaries", "USD_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("reviews"), "financial_summaries", "USD_2026-12_company")));
  });

  it("gives admin and hr finance the full salary register", async () => {
    const employee = await assertSucceeds(getDoc(doc(db("admin"), "employees", "emp-01")));
    expect(employee.data()?.monthlyCostMinor).toBe(500_000);
    await assertSucceeds(getDoc(doc(db("admin"), "employee_allocations", "emp-01_2026-12")));
    await assertSucceeds(getDoc(doc(db("admin"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertSucceeds(getDoc(doc(db("admin"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertSucceeds(getDoc(doc(db("admin"), "financial_summaries", "USD_2026-12_company")));
    const financeEmployee = await assertSucceeds(getDoc(doc(db("finance"), "employees", "emp-01")));
    expect(financeEmployee.data()?.monthlyCostMinor).toBe(500_000);
    await assertSucceeds(getDocs(query(collection(db("finance"), "employee_cost_lines"), where("currency", "==", "USD"), where("financialPeriod", "==", "2026-12"))));
  });

  it("does not let company-wide viewers read salary documents or shares", async () => {
    await assertSucceeds(getDoc(doc(db("viewer"), "financial_summaries", "USD_2026-12_company")));
    await assertFails(getDoc(doc(db("viewer"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("viewer"), "employee_allocations", "emp-01_2026-12")));
    await assertFails(getDoc(doc(db("viewer"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
  });

  it("blocks product assignment changes, cross-team writes, and salary fields on shares", async () => {
    await assertFails(updateDoc(doc(db("engage"), "users", "engage"), { role: "admin" }));
    await assertFails(updateDoc(doc(db("engage"), "users", "engage"), { productIds: ["bayengage", "bayreviews"] }));
    await assertFails(updateDoc(doc(db("engage"), "users", "engage"), { companyAccess: true }));
    await assertFails(setDoc(doc(db("engage"), "employee_cost_lines", "forged"), share("bayreviews", 250_000)));
    await assertFails(setDoc(doc(db("engage"), "employees", "emp-02"), { name: "Forged" }));
    await assertFails(setDoc(doc(db("admin"), "employee_cost_lines", "with-salary"), { ...share("bayengage", 250_000), monthlyCostMinor: 500_000 }));
    await assertSucceeds(setDoc(doc(db("admin"), "employee_cost_lines", "emp-01_2026-12_bayengage"), share("bayengage", 250_000)));
  });
});
