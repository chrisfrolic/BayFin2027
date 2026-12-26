import { getFirestore, type DocumentData, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { normalizeRole, type AccountStatus, type ManagedUser, type Role } from "../../shared/types";
import {
  accessDeniedMessage,
  allowedProductIds,
  companyAccessForRole,
  decideLoginMapping,
  isAllowedTargetBayEmail,
  managedUserDocId,
  managedUserFromProfile,
  normalizeEmail,
  parseManagedUserInput,
  statusFromDisabled,
} from "../../shared/user-management";
import { writeAuditLog } from "./audit";
import { assertAppCheck, callableSecurity, requireVerifiedEmail } from "./callable-auth";

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asManagedUser(id: string, data: DocumentData): ManagedUser {
  const role = normalizeRole(typeof data.role === "string" ? data.role : "viewer");
  return {
    id,
    email: normalizeEmail(typeof data.email === "string" ? data.email : ""),
    displayName: typeof data.displayName === "string" ? data.displayName : "",
    role,
    productIds: asStringArray(data.productIds),
    status: data.status === "inactive" ? "inactive" : "active",
    uid: typeof data.uid === "string" && data.uid ? data.uid : null,
    lastLoginAt: typeof data.lastLoginAt === "string" ? data.lastLoginAt : null,
    companyAccess: companyAccessForRole(role),
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
    createdBy: typeof data.createdBy === "string" ? data.createdBy : "",
  };
}

export async function requireActiveAppUser(uid: string, email: string): Promise<DocumentData> {
  const db = getFirestore();
  const normalized = normalizeEmail(email);
  const [profile, managed] = await Promise.all([
    db.collection("users").doc(uid).get(),
    normalized ? db.collection("managed_users").doc(managedUserDocId(normalized)).get() : Promise.resolve(null),
  ]);
  if (!managed?.exists) {
    throw new HttpsError("permission-denied", accessDeniedMessage("unregistered"));
  }
  const managedUid = typeof managed.data()?.uid === "string" ? managed.data()?.uid as string : "";
  if (managedUid && managedUid !== uid) {
    throw new HttpsError("permission-denied", accessDeniedMessage("conflict"));
  }
  if (managed.data()?.status !== "active" || profile.data()?.disabled === true || profile.data()?.status === "inactive") {
    throw new HttpsError("permission-denied", accessDeniedMessage("inactive"));
  }
  if (!profile.exists) {
    throw new HttpsError("permission-denied", accessDeniedMessage("unregistered"));
  }
  return profile.data() ?? {};
}

async function requireAdmin(uid: string, email: string): Promise<void> {
  const profile = await requireActiveAppUser(uid, email);
  if (profile.role !== "admin") {
    throw new HttpsError("permission-denied", "Only Admin can manage users.");
  }
}

function callerEmail(request: { auth?: { token?: { email?: unknown } } }): string {
  return typeof request.auth?.token?.email === "string" ? request.auth.token.email : "";
}

async function liveProductIds(): Promise<string[]> {
  const snap = await getFirestore().collection("products").get();
  return snap.docs.map((item) => item.id);
}

async function findProfileByEmail(email: string): Promise<QueryDocumentSnapshot | null> {
  const normalized = normalizeEmail(email);
  const exact = await getFirestore().collection("users").where("email", "==", normalized).limit(2).get();
  if (exact.size === 1) return exact.docs[0] ?? null;
  if (exact.size > 1) throw new HttpsError("already-exists", "More than one BayIQ profile uses this email.");
  const all = await getFirestore().collection("users").get();
  const matches = all.docs.filter((item) => normalizeEmail(typeof item.data().email === "string" ? item.data().email : "") === normalized);
  if (matches.length > 1) throw new HttpsError("already-exists", "More than one BayIQ profile uses this email.");
  return matches[0] ?? null;
}

async function writeProfile(uid: string, input: {
  email: string;
  displayName: string;
  role: Role;
  productIds: string[];
  status: AccountStatus;
  createdAt?: string;
  lastLoginAt?: string | null;
}): Promise<void> {
  const now = new Date().toISOString();
  const reference = getFirestore().collection("users").doc(uid);
  const existing = await reference.get();
  await reference.set({
    email: normalizeEmail(input.email),
    displayName: input.displayName,
    role: input.role,
    productIds: input.productIds,
    companyAccess: companyAccessForRole(input.role),
    status: input.status,
    disabled: input.status === "inactive",
    lastLoginAt: input.lastLoginAt ?? existing.data()?.lastLoginAt ?? null,
    createdAt: existing.exists ? String(existing.data()?.createdAt ?? input.createdAt ?? now) : (input.createdAt ?? now),
    updatedAt: now,
  }, { merge: true });
}

async function auditUserChange(action: string, documentId: string, actor: string, productIds: string[] = []): Promise<void> {
  await writeAuditLog({
    action,
    collection: "managed_users",
    documentId,
    productIds,
    actor,
    authType: "app_user",
  });
}

export async function backfillManagedUsers(): Promise<void> {
  const db = getFirestore();
  const [profiles, managed] = await Promise.all([
    db.collection("users").get(),
    db.collection("managed_users").get(),
  ]);
  const knownEmails = new Set(managed.docs.map((item) => normalizeEmail(typeof item.data().email === "string" ? item.data().email : "")));
  const knownUids = new Set(managed.docs.map((item) => (typeof item.data().uid === "string" ? item.data().uid : "")).filter(Boolean));
  const batch = db.batch();
  let writes = 0;
  for (const profile of profiles.docs) {
    const data = profile.data();
    const email = normalizeEmail(typeof data.email === "string" ? data.email : "");
    if (!email || knownUids.has(profile.id) || knownEmails.has(email)) continue;
    const record = managedUserFromProfile({
      uid: profile.id,
      email,
      displayName: typeof data.displayName === "string" ? data.displayName : email,
      role: typeof data.role === "string" ? data.role : "viewer",
      productIds: asStringArray(data.productIds),
      companyAccess: data.companyAccess === true,
      disabled: data.disabled === true,
      lastLoginAt: typeof data.lastLoginAt === "string" ? data.lastLoginAt : undefined,
      createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date().toISOString(),
      updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
    });
    batch.set(db.collection("managed_users").doc(managedUserDocId(email)), record);
    writes += 1;
  }
  if (writes > 0) await batch.commit();
}

async function backfillManagedUserFromProfile(uid: string, email: string, profile: DocumentData): Promise<void> {
  const normalized = normalizeEmail(email);
  if (!normalized || profile.disabled === true) return;
  const record = managedUserFromProfile({
    uid,
    email: normalized,
    displayName: typeof profile.displayName === "string" ? profile.displayName : normalized,
    role: typeof profile.role === "string" ? profile.role : "viewer",
    productIds: asStringArray(profile.productIds),
    companyAccess: profile.companyAccess === true,
    disabled: false,
    lastLoginAt: typeof profile.lastLoginAt === "string" ? profile.lastLoginAt : undefined,
    createdAt: typeof profile.createdAt === "string" ? profile.createdAt : new Date().toISOString(),
    updatedAt: typeof profile.updatedAt === "string" ? profile.updatedAt : new Date().toISOString(),
  });
  await getFirestore().collection("managed_users").doc(managedUserDocId(normalized)).set(record);
}

export async function mapAuthenticatedUser(uid: string, email: string, displayName: string): Promise<{ ok: true } | { ok: false; reason: "unregistered" | "inactive" | "conflict" }> {
  const db = getFirestore();
  const normalized = normalizeEmail(email);
  if (!normalized || !isAllowedTargetBayEmail(normalized)) {
    await writeAuditLog({
      action: "login_blocked_unregistered",
      collection: "auth",
      documentId: uid,
      actor: uid,
      authType: "app_user",
    });
    return { ok: false, reason: "unregistered" };
  }
  const profileRef = db.collection("users").doc(uid);
  const managedRef = db.collection("managed_users").doc(managedUserDocId(normalized));
  let [profile, managed] = await Promise.all([profileRef.get(), managedRef.get()]);
  if (profile.exists && profile.data()?.disabled !== true && !managed.exists) {
    await backfillManagedUserFromProfile(uid, normalized, profile.data() ?? {});
    managed = await managedRef.get();
  }
  const decision = decideLoginMapping({
    uid,
    uidProfileExists: profile.exists,
    uidDisabled: profile.data()?.disabled === true,
    managedExists: managed?.exists === true,
    managedStatus: managed?.exists ? (managed.data()?.status === "inactive" ? "inactive" : "active") : null,
    managedUid: typeof managed?.data()?.uid === "string" ? managed.data()?.uid as string : null,
  });

  if (decision.kind === "deny") {
    await writeAuditLog({
      action: decision.reason === "inactive" ? "login_blocked_disabled" : "login_blocked_unregistered",
      collection: "auth",
      documentId: uid,
      actor: uid,
      authType: "app_user",
    });
    return { ok: false, reason: decision.reason };
  }

  const now = new Date().toISOString();
  if (decision.kind === "existing") {
    await profileRef.set({ lastLoginAt: now, updatedAt: now, email: normalized || profile.data()?.email, status: "active", disabled: false }, { merge: true });
    if (managedRef && managed?.exists) {
      await managedRef.set({ lastLoginAt: now, uid, updatedAt: now }, { merge: true });
    }
    return { ok: true };
  }

  const managedData = managed?.data() ?? {};
  const role = normalizeRole(typeof managedData.role === "string" ? managedData.role : "viewer");
  const productIds = asStringArray(managedData.productIds);
  await writeProfile(uid, {
    email: normalized,
    displayName: typeof managedData.displayName === "string" && managedData.displayName ? managedData.displayName : (displayName || normalized),
    role,
    productIds,
    status: "active",
    createdAt: typeof managedData.createdAt === "string" ? managedData.createdAt : now,
    lastLoginAt: now,
  });
  if (managedRef) {
    await managedRef.set({ uid, lastLoginAt: now, updatedAt: now, status: "active" }, { merge: true });
  }
  await writeAuditLog({
    action: "user_mapped",
    collection: "users",
    documentId: uid,
    productIds,
    actor: uid,
    authType: "app_user",
  });
  return { ok: true };
}

export const listManagedUsers = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const uid = requireVerifiedEmail(request);
  await requireAdmin(uid, callerEmail(request));
  await backfillManagedUsers();
  const snap = await getFirestore().collection("managed_users").get();
  const users = snap.docs.map((item) => asManagedUser(item.id, item.data())).sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { users };
});

export const createManagedUser = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const actor = requireVerifiedEmail(request);
  await requireAdmin(actor, callerEmail(request));
  await backfillManagedUsers();
  let input;
  try {
    input = parseManagedUserInput(request.data, allowedProductIds(await liveProductIds()));
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid user.");
  }
  const db = getFirestore();
  const id = managedUserDocId(input.email);
  const existing = await db.collection("managed_users").doc(id).get();
  if (existing.exists) throw new HttpsError("already-exists", "That email is already in User Management.");
  const now = new Date().toISOString();
  const matched = await findProfileByEmail(input.email);
  const uid = matched?.id ?? null;
  const record = {
    email: input.email,
    displayName: input.displayName,
    role: input.role,
    productIds: input.productIds,
    status: input.status,
    uid,
    lastLoginAt: typeof matched?.data().lastLoginAt === "string" ? matched.data().lastLoginAt : null,
    companyAccess: companyAccessForRole(input.role),
    createdAt: now,
    updatedAt: now,
    createdBy: actor,
  };
  await db.collection("managed_users").doc(id).set(record);
  if (uid) {
    await writeProfile(uid, { ...input, lastLoginAt: record.lastLoginAt });
  }
  await auditUserChange("user_created", id, actor, input.productIds);
  return { user: { id, ...record } };
});

export const updateManagedUser = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const actor = requireVerifiedEmail(request);
  await requireAdmin(actor, callerEmail(request));
  const id = typeof request.data?.id === "string" ? request.data.id : "";
  if (!id) throw new HttpsError("invalid-argument", "User id is required.");
  const reference = getFirestore().collection("managed_users").doc(id);
  const existing = await reference.get();
  if (!existing.exists) throw new HttpsError("not-found", "That user is not in User Management.");
  const current = asManagedUser(existing.id, existing.data() ?? {});
  let input;
  try {
    input = parseManagedUserInput({ ...request.data, email: current.email }, allowedProductIds(await liveProductIds()));
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid user.");
  }
  if (current.uid === actor && input.role !== "admin") {
    throw new HttpsError("failed-precondition", "You cannot change your own Admin role.");
  }
  if (current.uid === actor && input.status === "inactive") {
    throw new HttpsError("failed-precondition", "You cannot deactivate your own account.");
  }
  const now = new Date().toISOString();
  await reference.set({
    displayName: input.displayName,
    role: input.role,
    productIds: input.productIds,
    status: input.status,
    companyAccess: companyAccessForRole(input.role),
    updatedAt: now,
  }, { merge: true });
  if (current.uid) {
    await writeProfile(current.uid, {
      email: current.email,
      displayName: input.displayName,
      role: input.role,
      productIds: input.productIds,
      status: input.status,
      lastLoginAt: current.lastLoginAt,
    });
  }
  if (current.role !== input.role) await auditUserChange("role_changed", id, actor, input.productIds);
  if (current.productIds.join("|") !== input.productIds.join("|")) await auditUserChange("product_allocation_changed", id, actor, input.productIds);
  if (current.status !== input.status) await auditUserChange(input.status === "active" ? "account_activated" : "account_deactivated", id, actor, input.productIds);
  if (current.displayName !== input.displayName) await auditUserChange("user_updated", id, actor, input.productIds);
  return { ok: true };
});

export const setManagedUserStatus = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const actor = requireVerifiedEmail(request);
  await requireAdmin(actor, callerEmail(request));
  const id = typeof request.data?.id === "string" ? request.data.id : "";
  const status = request.data?.status === "inactive" ? "inactive" : request.data?.status === "active" ? "active" : "";
  if (!id || !status) throw new HttpsError("invalid-argument", "User id and status are required.");
  const reference = getFirestore().collection("managed_users").doc(id);
  const existing = await reference.get();
  if (!existing.exists) throw new HttpsError("not-found", "That user is not in User Management.");
  const current = asManagedUser(existing.id, existing.data() ?? {});
  if (current.uid === actor && status === "inactive") {
    throw new HttpsError("failed-precondition", "You cannot deactivate your own account.");
  }
  const now = new Date().toISOString();
  await reference.set({ status, updatedAt: now }, { merge: true });
  if (current.uid) {
    await getFirestore().collection("users").doc(current.uid).set({
      status,
      disabled: status === "inactive",
      updatedAt: now,
    }, { merge: true });
  }
  await auditUserChange(status === "active" ? "account_activated" : "account_deactivated", id, actor, current.productIds);
  return { ok: true };
});

export const deleteManagedUser = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const actor = requireVerifiedEmail(request);
  await requireAdmin(actor, callerEmail(request));
  const id = typeof request.data?.id === "string" ? request.data.id : "";
  if (!id) throw new HttpsError("invalid-argument", "User id is required.");
  const db = getFirestore();
  const reference = db.collection("managed_users").doc(id);
  const existing = await reference.get();
  if (!existing.exists) throw new HttpsError("not-found", "That user is not in User Management.");
  const current = asManagedUser(existing.id, existing.data() ?? {});
  if (current.uid === actor) {
    throw new HttpsError("failed-precondition", "You cannot delete your own account.");
  }
  if (current.role === "admin" && current.status === "active") {
    const admins = await db.collection("managed_users").where("role", "==", "admin").get();
    const activeAdmins = admins.docs.filter((item) => item.data().status === "active");
    if (activeAdmins.length <= 1) {
      throw new HttpsError("failed-precondition", "Keep at least one active Admin account.");
    }
  }
  const batch = db.batch();
  batch.delete(reference);
  if (current.uid) batch.delete(db.collection("users").doc(current.uid));
  await batch.commit();
  await auditUserChange("user_deleted", id, actor, current.productIds);
  return { ok: true };
});

export const completeUserMapping = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const uid = requireVerifiedEmail(request);
  const email = typeof request.auth?.token.email === "string" ? request.auth.token.email : "";
  const displayName = typeof request.auth?.token.name === "string" ? request.auth.token.name : "";
  const result = await mapAuthenticatedUser(uid, email, displayName);
  if (!result.ok) {
    throw new HttpsError("permission-denied", accessDeniedMessage(result.reason));
  }
  return { ok: true };
});

export { statusFromDisabled };
