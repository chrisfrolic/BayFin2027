import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { seedApprovedUsers } from "./seed-approved";

const hostPort = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const [host, portText] = hostPort.split(":");
const stamp = "2026-12-23T00:00:00.000Z";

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

function managed(email: string, role: string, productIds: string[]) {
  return {
    email,
    displayName: email,
    role,
    productIds,
    status: "active",
    uid: null,
    lastLoginAt: null,
    companyAccess: role === "admin" || role === "hr_finance",
    createdAt: stamp,
    updatedAt: stamp,
    createdBy: "admin",
  };
}

describe("user management security rules", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-user-mgmt",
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
      await setDoc(doc(db, "users", "head"), profile("product_head", ["bayengage"], false, "head@targetbay.dev"));
      await setDoc(doc(db, "users", "viewer"), profile("viewer", ["inboxeagle"], false, "viewer@targetbay.dev"));
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "viewer", role: "viewer", productIds: ["inboxeagle"] },
      ], stamp);
      await setDoc(doc(db, "products", "bayengage"), { name: "BayEngage" });
      await setDoc(doc(db, "products", "inboxeagle"), { name: "InboxEagle" });
      await setDoc(doc(db, "revenue", "rev-engage"), {
        productId: "bayengage",
        categoryId: "subscriptions",
        amountMinor: 1000,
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
      await setDoc(doc(db, "revenue", "rev-eagle"), {
        productId: "inboxeagle",
        categoryId: "subscriptions",
        amountMinor: 1000,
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
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: true }).firestore();
  }

  it("lets Admin read the user directory and blocks everyone else", async () => {
    await assertSucceeds(getDocs(collection(db("admin"), "managed_users")));
    await assertFails(getDocs(collection(db("head"), "managed_users")));
    await assertFails(getDoc(doc(db("viewer"), "managed_users", "head%40targetbay.dev")));
  });

  it("blocks client writes of roles, products, and directory records", async () => {
    await assertFails(setDoc(doc(db("admin"), "managed_users", "new%40targetbay.dev"), managed("new@targetbay.dev", "viewer", ["bayengage"])));
    await assertFails(updateDoc(doc(db("admin"), "users", "head"), { role: "admin", updatedAt: stamp }));
    await assertFails(updateDoc(doc(db("admin"), "users", "head"), { productIds: ["bayengage", "inboxeagle"], updatedAt: stamp }));
    await assertFails(updateDoc(doc(db("head"), "users", "head"), { role: "admin" }));
    await assertFails(updateDoc(doc(db("head"), "users", "head"), { productIds: ["bayengage", "inboxeagle"] }));
    await assertFails(setDoc(doc(db("viewer"), "users", "viewer"), profile("admin", [], true, "viewer@targetbay.dev")));
  });

  it("keeps assigned product reads in force after mapping", async () => {
    await assertSucceeds(getDoc(doc(db("head"), "revenue", "rev-engage")));
    await assertFails(getDoc(doc(db("head"), "revenue", "rev-eagle")));
    await assertSucceeds(getDoc(doc(db("viewer"), "revenue", "rev-eagle")));
    await assertFails(getDoc(doc(db("viewer"), "revenue", "rev-engage")));
    await assertFails(setDoc(doc(db("viewer"), "revenue", "rev-viewer"), {
      productId: "inboxeagle",
      categoryId: "subscriptions",
      amountMinor: 1000,
      currency: "USD",
      transactionDate: "2026-12-05",
      financialPeriod: "2026-12",
      description: "Sale",
      referenceNumber: "",
      illustrative: false,
      createdBy: "viewer",
      createdAt: stamp,
      updatedAt: stamp,
      status: "posted",
    }));
  });

  it("denies deleted, inactive, and unregistered accounts", async () => {
    await assertSucceeds(getDoc(doc(db("head"), "revenue", "rev-engage")));
    await env.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), "managed_users", "head%40targetbay.dev"));
      await deleteDoc(doc(context.firestore(), "users", "head"));
    });
    await assertFails(getDoc(doc(db("head"), "revenue", "rev-engage")));
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", "viewer"), { ...profile("viewer", ["inboxeagle"], false, "viewer@targetbay.dev"), status: "inactive", disabled: true });
    });
    await assertFails(getDoc(doc(db("viewer"), "revenue", "rev-eagle")));
    const stranger = env.authenticatedContext("stranger", { email: "stranger@targetbay.dev", email_verified: true }).firestore();
    await assertFails(getDoc(doc(stranger, "revenue", "rev-eagle")));
    await assertFails(setDoc(doc(stranger, "users", "stranger"), profile("viewer", ["inboxeagle"], false, "stranger@targetbay.dev")));
  });
});
