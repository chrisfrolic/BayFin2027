import { createHash } from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { beforeUserCreated, beforeUserSignedIn } from "firebase-functions/v2/identity";
import { accessDeniedMessage } from "../../shared/user-management";
import { writeAuditLog } from "./audit";
import { assertAppCheck, callableSecurity, requireVerifiedEmail } from "./callable-auth";
import { completeUserMapping, mapAuthenticatedUser } from "./user-management";

const ALLOWED_SIGNUP_DOMAIN = "targetbay.com";

function emailAllowed(email: string | undefined): boolean {
  return typeof email === "string" && email.toLowerCase().endsWith(`@${ALLOWED_SIGNUP_DOMAIN}`);
}

export const beforeAccountCreated = beforeUserCreated(async (event) => {
  const user = event.data;
  if (!user?.email || !emailAllowed(user.email)) {
    throw new HttpsError("permission-denied", "Ask an administrator to create a TargetBay account.");
  }
  await writeAuditLog({
    action: "signup",
    collection: "auth",
    documentId: user.uid,
    actor: user.uid,
    authType: "app_user",
  });
});

export const beforeAccountSignedIn = beforeUserSignedIn(async (event) => {
  const user = event.data;
  if (!user?.uid) {
    throw new HttpsError("permission-denied", "Sign-in is not allowed.");
  }
  if (user.emailVerified === true) {
    const mapped = await mapAuthenticatedUser(user.uid, user.email ?? "", user.displayName ?? "");
    if (!mapped.ok) {
      throw new HttpsError("permission-denied", accessDeniedMessage(mapped.reason));
    }
  } else {
    const profile = await getFirestore().collection("users").doc(user.uid).get();
    if (profile.exists && profile.data()?.disabled === true) {
      await writeAuditLog({
        action: "login_blocked_disabled",
        collection: "auth",
        documentId: user.uid,
        actor: user.uid,
        authType: "app_user",
      });
      throw new HttpsError("permission-denied", "This account is disabled.");
    }
  }
  await writeAuditLog({
    action: "login",
    collection: "auth",
    documentId: user.uid,
    actor: user.uid,
    authType: "app_user",
  });
});

export const completeViewerProvision = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  requireVerifiedEmail(request);
  const email = typeof request.auth?.token.email === "string" ? request.auth.token.email : "";
  const displayName = typeof request.auth?.token.name === "string" ? request.auth.token.name : "";
  const mapped = await mapAuthenticatedUser(request.auth!.uid, email, displayName);
  if (!mapped.ok) {
    throw new HttpsError("permission-denied", accessDeniedMessage(mapped.reason));
  }
  return { ok: true };
});

export { completeUserMapping };

export const recordLogout = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in required.");
  await writeAuditLog({
    action: "logout",
    collection: "auth",
    documentId: request.auth.uid,
    actor: request.auth.uid,
    authType: "app_user",
  });
  return { ok: true };
});

export const recordFailedLogin = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const email = typeof request.data?.email === "string" ? request.data.email.trim().toLowerCase() : "";
  if (!email || email.length > 160 || !email.includes("@")) {
    throw new HttpsError("invalid-argument", "A valid email is required.");
  }
  const key = createHash("sha256").update(email).digest("hex");
  const reference = getFirestore().collection("auth_rate_limits").doc(key);
  const allowed = await getFirestore().runTransaction(async (transaction) => {
    const snap = await transaction.get(reference);
    const last = typeof snap.data()?.at === "number" ? snap.data()?.at as number : 0;
    const count = typeof snap.data()?.count === "number" ? snap.data()?.count as number : 0;
    if (Date.now() - last < 30_000) return false;
    if (count >= 20 && Date.now() - last < 15 * 60_000) return false;
    transaction.set(reference, { at: Date.now(), count: Date.now() - last > 15 * 60_000 ? 1 : count + 1 });
    return true;
  });
  if (!allowed) return { ok: true };
  await writeAuditLog({
    action: "login_failed",
    collection: "auth",
    documentId: key.slice(0, 16),
    actor: "",
    authType: "unauthenticated",
  });
  return { ok: true };
});
