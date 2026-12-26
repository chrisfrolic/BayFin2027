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

function aiCost() {
  return {
    name: "ChatGPT Team",
    categoryId: "ai-subscriptions",
    amountMinor: 40_000,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "OpenAI",
    productId: null,
    productIds: ["bayengage", "bayreviews"],
    description: "Shared AI seats",
    expenseType: "shared",
    allocationMethod: "equal",
    allocations: [
      { productId: "bayengage", percentBps: 5_000, amountMinor: 20_000 },
      { productId: "bayreviews", percentBps: 5_000, amountMinor: 20_000 },
    ],
    allocationTotalMinor: 40_000,
    lineIds: ["ai-shared_bayengage", "ai-shared_bayreviews"],
    notes: "",
    illustrative: false,
    createdBy: "admin",
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
    costType: "recurring",
    provider: "OpenAI",
    platformName: "ChatGPT Team",
    billingType: "recurring",
    billingPeriod: "monthly",
  };
}

function aiLine(productId: string, amountMinor: number, totalAmountMinor = amountMinor) {
  return {
    expenseId: "ai-shared",
    aiCostId: "ai-shared",
    productId,
    categoryId: "ai-subscriptions",
    name: "ChatGPT Team",
    amountMinor,
    totalAmountMinor,
    currency: "USD",
    transactionDate: "2026-12-08",
    financialPeriod: "2026-12",
    vendor: "OpenAI",
    description: "Shared AI seats",
    illustrative: false,
    status: "posted",
    costType: "recurring",
    provider: "OpenAI",
    platformName: "ChatGPT Team",
    billingType: "recurring",
    billingPeriod: "monthly",
  };
}

describe("AI cost RBAC", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-ai-rbac",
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
      await setDoc(doc(db, "users", "viewer"), profile("viewer", ["bayengage"], true));
      await setDoc(doc(db, "users", "empty"), profile("viewer", [], true));
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "finance", role: "hr_finance" },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "multi", role: "product_head", productIds: ["bayengage", "bayreviews"] },
        { uid: "viewer", role: "viewer", productIds: ["bayengage"] },
        { uid: "empty", role: "viewer" },
      ], stamp);
      await setDoc(doc(db, "ai_costs", "ai-shared"), aiCost());
      await setDoc(doc(db, "ai_cost_lines", "ai-shared_bayengage"), aiLine("bayengage", 20_000));
      await setDoc(doc(db, "ai_cost_lines", "ai-shared_bayreviews"), aiLine("bayreviews", 20_000));
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: true }).firestore();
  }

  it("exposes only the assigned product AI share", async () => {
    const own = await assertSucceeds(getDoc(doc(db("head"), "ai_cost_lines", "ai-shared_bayengage")));
    expect(own.data()?.amountMinor).toBe(20_000);
    await assertFails(getDoc(doc(db("head"), "ai_cost_lines", "ai-shared_bayreviews")));
    await assertFails(getDoc(doc(db("head"), "ai_costs", "ai-shared")));
    await assertSucceeds(getDoc(doc(db("viewer"), "ai_cost_lines", "ai-shared_bayengage")));
    await assertFails(getDoc(doc(db("viewer"), "ai_cost_lines", "ai-shared_bayreviews")));
    await assertFails(getDoc(doc(db("viewer"), "ai_costs", "ai-shared")));
    await assertFails(getDoc(doc(db("empty"), "ai_cost_lines", "ai-shared_bayengage")));
    await assertSucceeds(getDoc(doc(db("admin"), "ai_costs", "ai-shared")));
    await assertSucceeds(getDoc(doc(db("finance"), "ai_costs", "ai-shared")));
    await assertSucceeds(getDoc(doc(db("multi"), "ai_costs", "ai-shared")));
  });

  it("lets Admin and Finance write company AI costs and blocks Viewer writes", async () => {
    await assertSucceeds(setDoc(doc(db("admin"), "ai_cost_lines", "ai-shared_bayengage"), aiLine("bayengage", 20_000, 20_000)));
    await assertFails(setDoc(doc(db("admin"), "ai_cost_lines", "ai-shared_bayengage"), aiLine("bayengage", 20_000, 40_000)));
    await assertFails(updateDoc(doc(db("viewer"), "ai_costs", "ai-shared"), { amountMinor: 1, updatedAt: stamp }));
    await assertFails(updateDoc(doc(db("head"), "ai_costs", "ai-shared"), { notes: "nope", updatedAt: stamp }));
  });
});
