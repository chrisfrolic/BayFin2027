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

function category(name: string) {
  return { name, slug: name.toLowerCase(), sortOrder: 1, active: true, createdAt: stamp };
}

describe("category security rules", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "bayfin2027-categories",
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
      await setDoc(doc(db, "revenue_categories", "subscriptions"), category("Subscriptions"));
      await setDoc(doc(db, "expense_categories", "software"), category("Software"));
      await setDoc(doc(db, "marketing_categories", "ads"), category("Ads"));
      await setDoc(doc(db, "infrastructure_categories", "cloud-hosting"), category("Cloud Hosting"));
      await setDoc(doc(db, "ai_categories", "ai-subscriptions"), category("AI Subscriptions"));
    });
  });

  function db(uid: string) {
    return env.authenticatedContext(uid, { email: `${uid}@targetbay.dev`, email_verified: true }).firestore();
  }

  it("lets every signed-in role read categories and keeps writes with Admin", async () => {
    for (const uid of ["admin", "finance", "head", "viewer"]) {
      await assertSucceeds(getDoc(doc(db(uid), "revenue_categories", "subscriptions")));
      await assertSucceeds(getDoc(doc(db(uid), "expense_categories", "software")));
      await assertSucceeds(getDoc(doc(db(uid), "marketing_categories", "ads")));
      await assertSucceeds(getDoc(doc(db(uid), "infrastructure_categories", "cloud-hosting")));
      await assertSucceeds(getDoc(doc(db(uid), "ai_categories", "ai-subscriptions")));
    }

    await assertSucceeds(setDoc(doc(db("admin"), "revenue_categories", "services"), category("Services")));
    await assertSucceeds(updateDoc(doc(db("admin"), "expense_categories", "software"), { active: false }));
    await assertSucceeds(setDoc(doc(db("admin"), "marketing_categories", "seo"), category("SEO")));
    await assertSucceeds(setDoc(doc(db("admin"), "infrastructure_categories", "aws-services"), category("AWS Services")));
    await assertSucceeds(setDoc(doc(db("admin"), "ai_categories", "ai-api-usage"), category("AI API Usage")));
    await assertSucceeds(updateDoc(doc(db("admin"), "infrastructure_categories", "cloud-hosting"), { active: false }));

    for (const uid of ["finance", "head", "viewer"]) {
      await assertFails(setDoc(doc(db(uid), "revenue_categories", "blocked"), category("Blocked")));
      await assertFails(updateDoc(doc(db(uid), "expense_categories", "software"), { active: false }));
      await assertFails(setDoc(doc(db(uid), "marketing_categories", "blocked"), category("Blocked")));
      await assertFails(setDoc(doc(db(uid), "infrastructure_categories", "blocked"), category("Blocked")));
      await assertFails(setDoc(doc(db(uid), "ai_categories", "blocked"), category("Blocked")));
      await assertFails(updateDoc(doc(db(uid), "infrastructure_categories", "cloud-hosting"), { active: false }));
    }
  });

  it("blocks client deletes so category removal must go through the usage-checked backend", async () => {
    for (const uid of ["admin", "finance", "head", "viewer"]) {
      await assertFails(deleteDoc(doc(db(uid), "revenue_categories", "subscriptions")));
      await assertFails(deleteDoc(doc(db(uid), "expense_categories", "software")));
      await assertFails(deleteDoc(doc(db(uid), "marketing_categories", "ads")));
      await assertFails(deleteDoc(doc(db(uid), "infrastructure_categories", "cloud-hosting")));
      await assertFails(deleteDoc(doc(db(uid), "ai_categories", "ai-subscriptions")));
    }
  });
});
