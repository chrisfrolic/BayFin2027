import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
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

describe("role-based security matrix", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-rbac",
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
      await setDoc(doc(db, "users", "head"), profile("product_head", ["bayengage"], false));
      await setDoc(doc(db, "users", "legacy"), profile("product_manager", ["bayengage"], false));
      await setDoc(doc(db, "users", "viewer"), profile("viewer", ["bayengage"], false));
      await setDoc(doc(db, "users", "companyViewer"), profile("viewer", [], true));
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "finance", role: "hr_finance" },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "legacy", role: "product_manager", productIds: ["bayengage"] },
        { uid: "viewer", role: "viewer", productIds: ["bayengage"] },
        { uid: "companyViewer", role: "viewer" },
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
          { productId: "bayengage", percentBps: 5_000, amountMinor: 250_000 },
          { productId: "bayreviews", percentBps: 5_000, amountMinor: 250_000 },
        ],
        allocationTotalMinor: 500_000,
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
        amountMinor: 250_000,
        illustrative: false,
        status: "posted",
      });
      await setDoc(doc(db, "employee_cost_lines", "emp-01_2026-12_bayreviews"), {
        allocationId: "emp-01_2026-12",
        employeeId: "emp-01",
        productId: "bayreviews",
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
      });
      await setDoc(doc(db, "revenue", "rev-engage"), {
        productId: "bayengage",
        categoryId: "subscriptions",
        amountMinor: 50_000,
        currency: "USD",
        transactionDate: "2026-12-05",
        financialPeriod: "2026-12",
        description: "Sale",
        referenceNumber: "",
        illustrative: false,
        createdBy: "admin",
        createdAt: stamp,
        updatedAt: stamp,
        status: "posted",
      });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_company"), { scope: "company", productId: null, employeeCostMinor: 500_000 });
      await setDoc(doc(db, "audit_logs", "log-1"), {
        action: "update",
        collection: "revenue",
        documentId: "rev-engage",
        actor: "admin",
        at: stamp,
        source: "server",
      });
    });
  });

  function db(uid: string, verified = true) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: verified }).firestore();
  }

  it("isolates product employee shares and salary registers by role", async () => {
    await assertSucceeds(getDoc(doc(db("admin"), "employees", "emp-01")));
    await assertSucceeds(getDoc(doc(db("finance"), "employee_allocations", "emp-01_2026-12")));
    await assertSucceeds(getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertSucceeds(getDoc(doc(db("legacy"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("viewer"), "employee_cost_lines", "emp-01_2026-12_bayreviews")));
    await assertFails(getDoc(doc(db("companyViewer"), "employee_cost_lines", "emp-01_2026-12_bayengage")));
    await assertFails(getDoc(doc(db("companyViewer"), "financial_summaries", "USD_2026-12_company")));
    await assertFails(getDoc(doc(db("head"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("viewer"), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("head"), "employee_allocations", "emp-01_2026-12")));
    const share = await getDoc(doc(db("head"), "employee_cost_lines", "emp-01_2026-12_bayengage"));
    if (share.data()?.percentBps != null || share.data()?.monthlyCostMinor != null) {
      throw new Error("Assigned product shares must not expose salary or allocation percent.");
    }
  });

  it("blocks unauthorized financial, employee, role, and audit mutations", async () => {
    await assertFails(updateDoc(doc(db("viewer"), "revenue", "rev-engage"), { amountMinor: 1, updatedAt: stamp }));
    await assertFails(updateDoc(doc(db("head"), "revenue", "rev-engage"), { productId: "bayreviews", updatedAt: stamp }));
    await assertFails(updateDoc(doc(db("head"), "employees", "emp-01"), { monthlyCostMinor: 1, updatedAt: stamp }));
    await assertFails(setDoc(doc(db("finance"), "users", "finance"), { ...profile("admin", [], true), email: "finance@targetbay.dev" }));
    await assertFails(updateDoc(doc(db("finance"), "users", "viewer"), { role: "admin" }));
    await assertFails(updateDoc(doc(db("head"), "users", "head"), { role: "admin" }));
    await assertFails(setDoc(doc(db("admin"), "audit_logs", "forged"), { action: "create", source: "client" }));
    await assertFails(updateDoc(doc(db("admin"), "audit_logs", "log-1"), { action: "tamper" }));
    await assertFails(deleteDoc(doc(db("admin"), "audit_logs", "log-1")));
    await assertSucceeds(getDoc(doc(db("admin"), "audit_logs", "log-1")));
    await assertFails(getDoc(doc(db("finance"), "audit_logs", "log-1")));
  });

  it("denies unverified sessions even when a profile exists", async () => {
    await assertFails(getDoc(doc(db("admin", false), "employees", "emp-01")));
    await assertFails(getDoc(doc(db("head", false), "revenue", "rev-engage")));
    await assertFails(getDoc(doc(db("viewer", false), "employee_cost_lines", "emp-01_2026-12_bayengage")));
  });
});
