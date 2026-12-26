import { doc, setDoc, type Firestore } from "firebase/firestore";

export function managedUserDocId(email: string): string {
  return encodeURIComponent(email.trim().toLowerCase());
}

export async function seedApprovedUser(
  db: Firestore,
  uid: string,
  role: string,
  stamp: string,
  options: { productIds?: string[]; status?: "active" | "inactive"; email?: string } = {},
): Promise<void> {
  const email = (options.email ?? `${uid}@targetbay.dev`).trim().toLowerCase();
  await setDoc(doc(db, "managed_users", managedUserDocId(email)), {
    email,
    displayName: uid,
    role,
    productIds: options.productIds ?? [],
    status: options.status ?? "active",
    uid,
    lastLoginAt: null,
    companyAccess: role === "admin" || role === "hr_finance",
    createdAt: stamp,
    updatedAt: stamp,
    createdBy: "admin",
  });
}

export async function seedApprovedUsers(
  db: Firestore,
  users: Array<{ uid: string; role: string; productIds?: string[]; status?: "active" | "inactive"; email?: string }>,
  stamp: string,
): Promise<void> {
  for (const user of users) {
    await seedApprovedUser(db, user.uid, user.role, stamp, user);
  }
}
