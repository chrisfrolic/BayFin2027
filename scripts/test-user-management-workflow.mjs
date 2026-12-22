import { initializeApp as initializeAdmin } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const projectId = "bayfin2027";
const stamp = new Date().toISOString();

initializeAdmin({ projectId });
const adminAuth = getAdminAuth();
const adminDb = getAdminFirestore();

const app = initializeApp({
  apiKey: "demo",
  authDomain: "localhost",
  projectId,
  appId: "demo",
});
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
    return await adminAuth.getUserByEmail(email);
  } catch {
    return adminAuth.createUser({ email, password, emailVerified: true, displayName: email });
  }
}

async function signIn(email, password) {
  await signOut(auth).catch(() => undefined);
  await signInWithEmailAndPassword(auth, email, password);
}

async function main() {
  const adminPassword = "AdminPass123!";
  const headPassword = "HeadPass123!";
  const strangerPassword = "StrangerPass123!";
  const adminUser = await ensureAuthUser("admin.workflow@targetbay.com", adminPassword);
  const headUser = await ensureAuthUser("head.workflow@targetbay.com", headPassword);
  const strangerUser = await ensureAuthUser("stranger.workflow@targetbay.com", strangerPassword);

  await adminDb.collection("users").doc(adminUser.uid).set({
    email: "admin.workflow@targetbay.com",
    displayName: "Workflow Admin",
    role: "admin",
    productIds: [],
    companyAccess: true,
    disabled: false,
    createdAt: stamp,
    updatedAt: stamp,
  });
  for (const product of [
    ["bayengage", "BayEngage"],
    ["bayreviews", "BayReviews"],
    ["inboxeagle", "InboxEagle"],
  ]) {
    await adminDb.collection("products").doc(product[0]).set({ name: product[1], archived: false });
  }
  await adminDb.collection("revenue").doc("rev-engage").set({
    productId: "bayengage",
    categoryId: "subscriptions",
    amountMinor: 1000,
    currency: "USD",
    transactionDate: "2026-12-05",
    financialPeriod: "2026-12",
    description: "Sale",
    referenceNumber: "",
    illustrative: false,
    createdBy: adminUser.uid,
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
  });
  await adminDb.collection("revenue").doc("rev-eagle").set({
    productId: "inboxeagle",
    categoryId: "subscriptions",
    amountMinor: 1000,
    currency: "USD",
    transactionDate: "2026-12-05",
    financialPeriod: "2026-12",
    description: "Sale",
    referenceNumber: "",
    illustrative: false,
    createdBy: adminUser.uid,
    createdAt: stamp,
    updatedAt: stamp,
    status: "posted",
  });

  await signIn("admin.workflow@targetbay.com", adminPassword);
  const created = await httpsCallable(functions, "createManagedUser")({
    displayName: "Workflow Head",
    email: "Head.Workflow@TargetBay.com",
    role: "product_head",
    productIds: ["bayengage"],
    status: "active",
  });
  assert(created.data?.user?.email === "head.workflow@targetbay.com", "Admin create should normalize the email.");
  const pendingProfile = await adminDb.collection("users").doc(headUser.uid).get();
  assert(!pendingProfile.exists, "Creating a user must not create a Firebase-mapped profile before login.");

  await signIn("head.workflow@targetbay.com", headPassword);
  await httpsCallable(functions, "completeUserMapping")();
  const mapped = await getDoc(doc(db, "users", headUser.uid));
  assert(mapped.exists(), "First login should create the UID profile.");
  assert(mapped.data()?.role === "product_head", "Mapped role should come from User Management.");
  assert(JSON.stringify(mapped.data()?.productIds) === JSON.stringify(["bayengage"]), "Mapped products should come from User Management.");
  const ownRevenue = await getDoc(doc(db, "revenue", "rev-engage"));
  assert(ownRevenue.exists(), "Product Head should read the assigned product.");
  let deniedOtherProduct = false;
  try {
    await getDoc(doc(db, "revenue", "rev-eagle"));
  } catch {
    deniedOtherProduct = true;
  }
  assert(deniedOtherProduct, "Product Head should not read an unassigned product.");

  await signIn("admin.workflow@targetbay.com", adminPassword);
  const listed = await httpsCallable(functions, "listManagedUsers")();
  const managed = (listed.data?.users ?? []).find((user) => user.email === "head.workflow@targetbay.com");
  assert(managed?.uid === headUser.uid, "Directory should bind the Firebase UID after first login.");
  await httpsCallable(functions, "updateManagedUser")({
    id: managed.id,
    displayName: "Workflow Head",
    role: "product_head",
    productIds: ["bayengage", "inboxeagle"],
    status: "active",
  });

  await signIn("head.workflow@targetbay.com", headPassword);
  const updated = await getDoc(doc(db, "users", headUser.uid));
  assert(JSON.stringify(updated.data()?.productIds) === JSON.stringify(["bayengage", "inboxeagle"]), "Admin allocation changes should update the UID profile.");
  const newlyAllowed = await getDoc(doc(db, "revenue", "rev-eagle"));
  assert(newlyAllowed.exists(), "Updated product allocation should take effect on the next read.");

  let strangerDenied = false;
  try {
    await signIn("stranger.workflow@targetbay.com", strangerPassword);
    await httpsCallable(functions, "completeUserMapping")();
  } catch (error) {
    strangerDenied = /Contact the Admin/i.test(error instanceof Error ? error.message : String(error));
  }
  const strangerProfile = await adminDb.collection("users").doc(strangerUser.uid).get();
  assert(strangerDenied, "Unregistered emails must be denied.");
  assert(!strangerProfile.exists, "Unregistered login must not create a viewer profile.");

  const audits = await adminDb.collection("audit_logs").get();
  const actions = new Set(audits.docs.map((item) => item.data().action));
  assert(actions.has("user_created"), "User creation should be audited.");
  assert(actions.has("user_mapped"), "First-login mapping should be audited.");
  assert(actions.has("product_allocation_changed"), "Product allocation changes should be audited.");

  console.log("User management workflow passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
