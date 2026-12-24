import { initializeApp as initializeAdmin } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, deleteDoc, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const projectId = "bayfin2027";
const stamp = "2026-12-16T00:00:00.000Z";
const inUseMessage = "This category is already used in existing transactions and cannot be deleted. You can disable it to prevent future use.";

initializeAdmin({ projectId });
const adminAuth = getAdminAuth();
const adminDb = getAdminFirestore();

const app = initializeApp({ apiKey: "demo", authDomain: "localhost", projectId, appId: "demo" });
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "asia-south1");
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
connectFirestoreEmulator(db, "127.0.0.1", 8080);
connectFunctionsEmulator(functions, "127.0.0.1", 5001);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function ensureAuthUser(email, password) {
  try {
    const existing = await adminAuth.getUserByEmail(email);
    return adminAuth.updateUser(existing.uid, { password, emailVerified: true, disabled: false });
  } catch {
    return adminAuth.createUser({ email, password, emailVerified: true, displayName: email });
  }
}

async function signIn(email, password) {
  await signOut(auth).catch(() => undefined);
  await signInWithEmailAndPassword(auth, email, password);
}

function category(name) {
  return { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), sortOrder: 10, active: true, createdAt: stamp };
}

async function expectDenied(promise, label) {
  try {
    await promise;
    throw new Error(`${label} should have been denied.`);
  } catch (error) {
    if (error instanceof Error && error.message === `${label} should have been denied.`) throw error;
  }
}

async function main() {
  const password = "CategoryPass123!";
  const adminUser = await ensureAuthUser("admin.categories@targetbay.com", password);
  const financeUser = await ensureAuthUser("finance.categories@targetbay.com", password);
  const headUser = await ensureAuthUser("head.categories@targetbay.com", password);
  const viewerUser = await ensureAuthUser("viewer.categories@targetbay.com", password);

  const profiles = [
    [adminUser.uid, "admin.categories@targetbay.com", "admin", [], true],
    [financeUser.uid, "finance.categories@targetbay.com", "hr_finance", [], true],
    [headUser.uid, "head.categories@targetbay.com", "product_head", ["bayengage"], false],
    [viewerUser.uid, "viewer.categories@targetbay.com", "viewer", ["bayengage"], false],
  ];
  for (const [uid, email, role, productIds, companyAccess] of profiles) {
    await adminDb.collection("users").doc(uid).set({
      email, displayName: role, role, productIds, companyAccess, disabled: false, createdAt: stamp, updatedAt: stamp,
    });
    await adminDb.collection("managed_users").doc(encodeURIComponent(email)).set({
      email, displayName: role, role, productIds, status: "active", uid, companyAccess, createdAt: stamp, updatedAt: stamp, createdBy: adminUser.uid,
    });
  }

  await adminDb.collection("products").doc("bayengage").set({
    name: "BayEngage", code: "BAYENG", description: "BayEngage", status: "active", logoUrl: "", manager: "", launchDate: "", website: "", archived: false, illustrative: false, createdAt: stamp, updatedAt: stamp, createdBy: adminUser.uid,
  });
  await adminDb.collection("settings").doc("app").set({
    companyName: "TargetBay", defaultCurrency: "USD", financialYearStartMonth: 1, sampleData: false, closedThroughPeriod: "",
  });

  const seeds = [
    ["revenue_categories", "rev-used", "Used Revenue"],
    ["revenue_categories", "rev-unused", "Unused Revenue"],
    ["revenue_categories", "rev-void", "Void Revenue"],
    ["expense_categories", "exp-used", "Used Expense"],
    ["expense_categories", "exp-unused", "Unused Expense"],
    ["expense_categories", "exp-line", "Line Expense"],
    ["marketing_categories", "mkt-used", "Used Marketing"],
    ["marketing_categories", "mkt-unused", "Unused Marketing"],
    ["marketing_categories", "mkt-void", "Void Marketing"],
    ["infrastructure_categories", "infra-used", "Used Infrastructure"],
    ["infrastructure_categories", "infra-unused", "Unused Infrastructure"],
    ["infrastructure_categories", "aws-services", "AWS Services"],
  ];
  for (const [collection, id, name] of seeds) {
    await adminDb.collection(collection).doc(id).set(category(name));
  }

  await adminDb.collection("revenue").doc("rev-used-1").set({
    productId: "bayengage", categoryId: "rev-used", amountMinor: 1000, currency: "USD", transactionDate: "2026-12-05", financialPeriod: "2026-12", description: "Sale", referenceNumber: "", illustrative: false, createdBy: adminUser.uid, createdAt: stamp, updatedAt: stamp, status: "posted",
  });
  await adminDb.collection("revenue").doc("rev-void-1").set({
    productId: "bayengage", categoryId: "rev-void", amountMinor: 500, currency: "USD", transactionDate: "2026-11-05", financialPeriod: "2026-11", description: "Old sale", referenceNumber: "", illustrative: false, createdBy: adminUser.uid, createdAt: stamp, updatedAt: stamp, status: "void",
  });
  await adminDb.collection("expenses").doc("exp-used-1").set({
    name: "Tools", categoryId: "exp-used", amountMinor: 2500, currency: "USD", transactionDate: "2026-12-08", financialPeriod: "2026-12", vendor: "Vendor", productId: "bayengage", productIds: ["bayengage"], description: "Tools", expenseType: "direct", allocationMethod: "direct", allocations: [{ productId: "bayengage", percentBps: 10000, amountMinor: 2500 }], allocationTotalMinor: 2500, lineIds: ["exp-used-1_bayengage"], notes: "", illustrative: false, createdBy: adminUser.uid, createdAt: stamp, updatedAt: stamp, status: "posted",
  });
  await adminDb.collection("expense_lines").doc("exp-line-1_bayengage").set({
    expenseId: "exp-line-1", productId: "bayengage", categoryId: "exp-line", name: "Archived tools", amountMinor: 1200, totalAmountMinor: 1200, currency: "USD", transactionDate: "2026-10-08", financialPeriod: "2026-10", vendor: "Vendor", description: "Archived", illustrative: false, status: "void",
  });
  await adminDb.collection("marketing_costs").doc("mkt-used-1").set({
    name: "Ads", categoryId: "mkt-used", amountMinor: 3000, currency: "USD", transactionDate: "2026-12-09", financialPeriod: "2026-12", vendor: "Google", productId: "bayengage", productIds: ["bayengage"], description: "Ads", expenseType: "direct", allocationMethod: "direct", allocations: [{ productId: "bayengage", percentBps: 10000, amountMinor: 3000 }], allocationTotalMinor: 3000, lineIds: ["mkt-used-1_bayengage"], notes: "", illustrative: false, createdBy: adminUser.uid, createdAt: stamp, updatedAt: stamp, status: "posted", channel: "google", campaignName: "Launch",
  });
  await adminDb.collection("infrastructure_costs").doc("infra-used-1").set({
    name: "Used host", infraCategory: "infra-used", amountMinor: 4000, currency: "USD", transactionDate: "2026-12-10", financialPeriod: "2026-12", vendor: "Host", description: "Used", allocationMethod: "direct", allocations: [{ productId: "bayengage", percentBps: 10000, amountMinor: 4000 }], allocationTotalMinor: 4000, productIds: ["bayengage"], lineIds: ["infra-used-1_bayengage"], notes: "", illustrative: false, createdBy: adminUser.uid, createdAt: stamp, updatedAt: stamp, status: "posted",
  });
  await adminDb.collection("infrastructure_costs").doc("infra-legacy-1").set({
    name: "Legacy AWS", infraCategory: "aws", amountMinor: 1500, currency: "USD", transactionDate: "2026-12-11", financialPeriod: "2026-12", vendor: "Amazon", description: "Legacy", allocationMethod: "direct", allocations: [{ productId: "bayengage", percentBps: 10000, amountMinor: 1500 }], allocationTotalMinor: 1500, productIds: ["bayengage"], lineIds: ["infra-legacy-1_bayengage"], notes: "", illustrative: false, createdBy: adminUser.uid, createdAt: stamp, updatedAt: stamp, status: "void",
  });
  await adminDb.collection("marketing_cost_lines").doc("mkt-void-1_bayengage").set({
    expenseId: "mkt-void-1", marketingCostId: "mkt-void-1", productId: "bayengage", categoryId: "mkt-void", name: "Old ads", amountMinor: 800, totalAmountMinor: 800, currency: "USD", transactionDate: "2026-09-09", financialPeriod: "2026-09", vendor: "Meta", description: "Old", illustrative: false, status: "void", channel: "facebook", campaignName: "Old",
  });

  const remove = httpsCallable(functions, "deleteCategory");

  await signIn("finance.categories@targetbay.com", password);
  await expectDenied(remove({ kind: "revenue_categories", id: "rev-unused" }), "HR delete");
  await signIn("head.categories@targetbay.com", password);
  await expectDenied(remove({ kind: "expense_categories", id: "exp-unused" }), "Product Head delete");
  await signIn("viewer.categories@targetbay.com", password);
  await expectDenied(remove({ kind: "marketing_categories", id: "mkt-unused" }), "Viewer delete");
  await expectDenied(remove({ kind: "infrastructure_categories", id: "infra-unused" }), "Viewer infrastructure delete");

  await signIn("admin.categories@targetbay.com", password);
  await expectDenied(deleteDoc(doc(db, "revenue_categories", "rev-unused")), "Admin client delete");

  for (const [kind, id] of [["revenue_categories", "rev-used"], ["revenue_categories", "rev-void"], ["expense_categories", "exp-used"], ["expense_categories", "exp-line"], ["marketing_categories", "mkt-used"], ["marketing_categories", "mkt-void"], ["infrastructure_categories", "infra-used"], ["infrastructure_categories", "aws-services"]]) {
    try {
      await remove({ kind, id });
      throw new Error(`${kind}/${id} should have been blocked as in use.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      assert(message.includes(inUseMessage) || message.includes("cannot be deleted"), `${kind}/${id} in-use message: ${message}`);
      const snap = await getDoc(doc(db, kind, id));
      assert(snap.exists(), `${kind}/${id} must remain after a blocked delete.`);
    }
  }

  const revenueBefore = (await adminDb.collection("revenue").doc("rev-used-1").get()).data();
  await remove({ kind: "revenue_categories", id: "rev-unused" });
  await remove({ kind: "expense_categories", id: "exp-unused" });
  await remove({ kind: "marketing_categories", id: "mkt-unused" });
  await remove({ kind: "infrastructure_categories", id: "infra-unused" });
  assert(!(await getDoc(doc(db, "revenue_categories", "rev-unused"))).exists(), "Unused revenue category should be deleted.");
  assert(!(await getDoc(doc(db, "expense_categories", "exp-unused"))).exists(), "Unused expense category should be deleted.");
  assert(!(await getDoc(doc(db, "marketing_categories", "mkt-unused"))).exists(), "Unused marketing category should be deleted.");
  assert(!(await getDoc(doc(db, "infrastructure_categories", "infra-unused"))).exists(), "Unused infrastructure category should be deleted.");

  await updateDoc(doc(db, "revenue_categories", "rev-used"), { active: false });
  await updateDoc(doc(db, "expense_categories", "exp-used"), { active: false });
  await updateDoc(doc(db, "marketing_categories", "mkt-used"), { active: false });
  await updateDoc(doc(db, "infrastructure_categories", "infra-used"), { active: false });
  assert((await getDoc(doc(db, "revenue_categories", "rev-used"))).data()?.active === false, "Used revenue category should disable.");
  assert((await getDoc(doc(db, "expense_categories", "exp-used"))).data()?.name === "Used Expense", "Disabled expense category keeps its name.");
  assert((await getDoc(doc(db, "marketing_categories", "mkt-used"))).data()?.active === false, "Used marketing category should disable.");
  assert((await getDoc(doc(db, "infrastructure_categories", "infra-used"))).data()?.active === false, "Used infrastructure category should disable.");
  assert((await adminDb.collection("infrastructure_costs").doc("infra-used-1").get()).data()?.infraCategory === "infra-used", "Disabled infrastructure category keeps historical records.");
  assert((await adminDb.collection("infrastructure_costs").doc("infra-legacy-1").get()).data()?.infraCategory === "aws", "Legacy infrastructure records keep their stored category.");

  const revenueAfter = (await adminDb.collection("revenue").doc("rev-used-1").get()).data();
  assert(JSON.stringify(revenueBefore) === JSON.stringify(revenueAfter), "Revenue records must stay unchanged.");
  assert((await adminDb.collection("revenue").doc("rev-void-1").get()).data()?.categoryId === "rev-void", "Void revenue keeps its category.");
  assert((await adminDb.collection("expense_lines").doc("exp-line-1_bayengage").get()).data()?.categoryId === "exp-line", "Void expense lines keep their category.");
  assert((await adminDb.collection("marketing_cost_lines").doc("mkt-void-1_bayengage").get()).data()?.categoryId === "mkt-void", "Void marketing lines keep their category.");

  await signIn("finance.categories@targetbay.com", password);
  await expectDenied(setDoc(doc(db, "expense_categories", "finance-new"), category("Finance New")), "HR create");
  await expectDenied(updateDoc(doc(db, "expense_categories", "exp-used"), { active: true }), "HR disable");
  await expectDenied(setDoc(doc(db, "infrastructure_categories", "finance-infra"), category("Finance Infra")), "HR infrastructure create");
  await expectDenied(updateDoc(doc(db, "infrastructure_categories", "infra-used"), { active: true }), "HR infrastructure enable");

  console.log("Category delete emulator checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
