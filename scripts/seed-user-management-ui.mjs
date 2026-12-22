import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

initializeApp({ projectId: "bayfin2027" });
const auth = getAuth();
const db = getFirestore();
const stamp = new Date().toISOString();

async function ensureUser(email, password, displayName) {
  try {
    return await auth.getUserByEmail(email);
  } catch {
    return auth.createUser({ email, password, emailVerified: true, displayName });
  }
}

const admin = await ensureUser("admin.ui@targetbay.com", "AdminPass123!", "UI Admin");
await ensureUser("head.ui@targetbay.com", "HeadPass123!", "UI Head");

await db.collection("users").doc(admin.uid).set({
  email: "admin.ui@targetbay.com",
  displayName: "UI Admin",
  role: "admin",
  productIds: [],
  companyAccess: true,
  disabled: false,
  createdAt: stamp,
  updatedAt: stamp,
});

for (const [id, name, code] of [
  ["bayengage", "BayEngage", "BAYENG"],
  ["bayreviews", "BayReviews", "BAYREV"],
  ["bayrewards", "BayRewards", "BAYRWD"],
  ["cuezoe", "CueZoe", "CUEZOE"],
  ["inboxeagle", "InboxEagle", "INEAGL"],
]) {
  await db.collection("products").doc(id).set({
    name,
    code,
    description: name,
    status: "active",
    logoUrl: "",
    manager: "",
    launchDate: "",
    website: "",
    archived: false,
    illustrative: false,
    createdAt: stamp,
    updatedAt: stamp,
    createdBy: admin.uid,
  });
}

await db.collection("settings").doc("app").set({
  companyName: "TargetBay",
  defaultCurrency: "USD",
  financialYearStartMonth: 1,
  sampleData: false,
  closedThroughPeriod: "",
});

console.log("Seeded UI admin admin.ui@targetbay.com");
