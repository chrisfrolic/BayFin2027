import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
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

function marketingCost() {
  return {
    name: "Shared campaign",
    categoryId: "ads",
    amountMinor: 40_000,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "Agency",
    productId: null,
    productIds: ["bayengage", "bayreviews"],
    description: "Shared marketing",
    expenseType: "shared",
    allocationMethod: "equal",
    allocations: [
      { productId: "bayengage", percentBps: 5_000, amountMinor: 20_000 },
      { productId: "bayreviews", percentBps: 5_000, amountMinor: 20_000 },
    ],
    allocationTotalMinor: 40_000,
    lineIds: ["mkt-shared_bayengage", "mkt-shared_bayreviews"],
    notes: "",
    illustrative: false,
    createdBy: "admin",
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
    channel: "google",
    campaignName: "Shared campaign",
  };
}

function marketingLine(productId: string, amountMinor: number, totalAmountMinor = amountMinor) {
  return {
    expenseId: "mkt-shared",
    marketingCostId: "mkt-shared",
    productId,
    categoryId: "ads",
    name: "Shared campaign",
    amountMinor,
    totalAmountMinor,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "Agency",
    description: "Shared marketing",
    illustrative: false,
    status: "posted",
    channel: "google",
    campaignName: "Shared campaign",
  };
}

describe("marketing cost RBAC", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-marketing-rbac",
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
      await setDoc(doc(db, "users", "head"), profile("product_head", ["bayengage"], true));
      await setDoc(doc(db, "users", "multi"), profile("product_head", ["bayengage", "bayreviews"], false));
      await setDoc(doc(db, "users", "legacy"), profile("product_manager", ["bayengage"], false));
      await setDoc(doc(db, "users", "viewer"), profile("viewer", ["bayengage"], true));
      await setDoc(doc(db, "users", "empty"), profile("viewer", [], true));
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "finance", role: "hr_finance" },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "multi", role: "product_head", productIds: ["bayengage", "bayreviews"] },
        { uid: "legacy", role: "product_manager", productIds: ["bayengage"] },
        { uid: "viewer", role: "viewer", productIds: ["bayengage"] },
        { uid: "empty", role: "viewer" },
      ], stamp);
      await setDoc(doc(db, "marketing_costs", "mkt-shared"), marketingCost());
      await setDoc(doc(db, "marketing_cost_lines", "mkt-shared_bayengage"), marketingLine("bayengage", 20_000));
      await setDoc(doc(db, "marketing_cost_lines", "mkt-shared_bayreviews"), marketingLine("bayreviews", 20_000));
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_company"), { scope: "company", productId: null, marketingCostMinor: 40_000 });
      await setDoc(doc(db, "financial_summaries", "USD_2026-12_bayengage"), { scope: "product", productId: "bayengage", marketingCostMinor: 20_000 });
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

  it("exposes only the assigned product marketing share and ignores leftover companyAccess", async () => {
    const own = await assertSucceeds(getDoc(doc(db("head"), "marketing_cost_lines", "mkt-shared_bayengage")));
    expect(own.data()?.amountMinor).toBe(20_000);
    expect(own.data()?.totalAmountMinor).toBe(20_000);
    await assertFails(getDoc(doc(db("head"), "marketing_cost_lines", "mkt-shared_bayreviews")));
    await assertFails(getDoc(doc(db("head"), "marketing_costs", "mkt-shared")));
    await assertFails(getDoc(doc(db("head"), "financial_summaries", "USD_2026-12_company")));
    await assertSucceeds(getDoc(doc(db("head"), "financial_summaries", "USD_2026-12_bayengage")));
    await assertSucceeds(getDoc(doc(db("viewer"), "marketing_cost_lines", "mkt-shared_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "marketing_cost_lines", "mkt-shared_bayreviews")));
    await assertFails(getDoc(doc(db("viewer"), "marketing_costs", "mkt-shared")));
    await assertFails(getDoc(doc(db("empty"), "marketing_cost_lines", "mkt-shared_bayengage")));
    await assertFails(getDoc(doc(db("empty"), "financial_summaries", "USD_2026-12_company")));
    await assertSucceeds(getDoc(doc(db("admin"), "marketing_costs", "mkt-shared")));
    await assertSucceeds(getDoc(doc(db("finance"), "marketing_costs", "mkt-shared")));
    await assertSucceeds(getDoc(doc(db("finance"), "financial_summaries", "USD_2026-12_company")));
    await assertSucceeds(getDoc(doc(db("multi"), "marketing_costs", "mkt-shared")));
    await assertSucceeds(getDoc(doc(db("legacy"), "marketing_cost_lines", "mkt-shared_bayengage")));
  });

  it("rejects marketing lines that store the parent campaign total", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "marketing_costs", "mkt-shared"), marketingCost());
    });
    await assertFails(setDoc(doc(db("admin"), "marketing_cost_lines", "mkt-shared_bayengage"), marketingLine("bayengage", 20_000, 40_000)));
    await assertSucceeds(setDoc(doc(db("admin"), "marketing_cost_lines", "mkt-shared_bayengage"), marketingLine("bayengage", 20_000, 20_000)));
    await assertFails(setDoc(doc(db("head"), "marketing_cost_lines", "mkt-shared_bayengage"), marketingLine("bayengage", 20_000, 40_000)));
    await assertFails(updateDoc(doc(db("viewer"), "marketing_costs", "mkt-shared"), { amountMinor: 1, updatedAt: stamp }));
    await assertFails(setDoc(doc(db("head"), "revenue", "rev-reviews"), {
      productId: "bayreviews",
      categoryId: "subscriptions",
      amountMinor: 1,
      currency: "USD",
      transactionDate: "2026-12-05",
      financialPeriod: "2026-12",
      description: "Nope",
      referenceNumber: "",
      illustrative: false,
      createdBy: "head",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
    await assertFails(getDoc(doc(db("head"), "revenue", "rev-reviews")));
  });
});
