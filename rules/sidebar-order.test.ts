import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc } from "firebase/firestore";
import { seedApprovedUsers } from "./seed-approved";

const hostPort = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const [host, portText] = hostPort.split(":");
const stamp = "2026-12-16T00:00:00.000Z";
const defaultOrder = ["overview", "workspace", "products", "revenue", "expenses", "ai-costs", "marketing-costs", "employees", "infrastructure", "reports", "settings"];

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

function sidebar(updatedBy: string, moduleIds: string[] = defaultOrder) {
  return { moduleIds, updatedAt: stamp, updatedBy };
}

describe("global sidebar order rules", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-sidebar",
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
      await setDoc(doc(db, "users", "viewer"), profile("viewer", ["bayengage"], false));
      await seedApprovedUsers(db, [
        { uid: "admin", role: "admin" },
        { uid: "finance", role: "hr_finance" },
        { uid: "head", role: "product_head", productIds: ["bayengage"] },
        { uid: "viewer", role: "viewer", productIds: ["bayengage"] },
      ], stamp);
      await setDoc(doc(db, "settings", "sidebar"), sidebar("admin"));
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: true }).firestore();
  }

  it("lets every signed-in role read the shared sidebar order", async () => {
    await assertSucceeds(getDoc(doc(db("admin"), "settings", "sidebar")));
    await assertSucceeds(getDoc(doc(db("finance"), "settings", "sidebar")));
    await assertSucceeds(getDoc(doc(db("head"), "settings", "sidebar")));
    await assertSucceeds(getDoc(doc(db("viewer"), "settings", "sidebar")));
  });

  it("lets only Admin write a complete approved module order", async () => {
    const next = ["overview", "revenue", "products", "expenses", "ai-costs", "marketing-costs", "employees", "infrastructure", "workspace", "reports", "settings"];
    await assertSucceeds(setDoc(doc(db("admin"), "settings", "sidebar"), sidebar("admin", next)));
    await assertFails(setDoc(doc(db("finance"), "settings", "sidebar"), sidebar("finance", next)));
    await assertFails(setDoc(doc(db("head"), "settings", "sidebar"), sidebar("head", next)));
    await assertFails(setDoc(doc(db("viewer"), "settings", "sidebar"), sidebar("viewer", next)));
  });

  it("rejects unknown modules, incomplete lists, and writes attributed to another user", async () => {
    await assertFails(setDoc(doc(db("admin"), "settings", "sidebar"), sidebar("admin", [...defaultOrder.slice(0, 10), "payroll"])));
    await assertFails(setDoc(doc(db("admin"), "settings", "sidebar"), sidebar("admin", defaultOrder.slice(0, 10))));
    await assertFails(setDoc(doc(db("admin"), "settings", "sidebar"), sidebar("finance")));
    await assertFails(setDoc(doc(db("admin"), "settings", "sidebar"), { ...sidebar("admin"), extra: true }));
  });

  it("lets only Admin reset the company-wide order", async () => {
    await assertFails(deleteDoc(doc(db("finance"), "settings", "sidebar")));
    await assertFails(deleteDoc(doc(db("viewer"), "settings", "sidebar")));
    await assertSucceeds(deleteDoc(doc(db("admin"), "settings", "sidebar")));
  });
});
