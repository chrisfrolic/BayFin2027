import { getRedirectResult, GoogleAuthProvider, type Auth, type UserCredential } from "firebase/auth";
import { INACTIVE_ACCESS_MESSAGE, UNREGISTERED_ACCESS_MESSAGE } from "@shared/user-management";

export const UNAUTHORIZED_GOOGLE_MESSAGE = "This Google account is not authorized for BayIQ. Contact the Admin.";
export const GOOGLE_SIGNIN_INCOMPLETE_MESSAGE = "Google sign-in did not complete. Use a TargetBay Google account registered by Admin.";
export const GOOGLE_SIGNIN_PENDING_KEY = "bayiq.google.pending";
export const GOOGLE_SIGNIN_ERROR_KEY = "bayiq.google.error";

let redirectResult: Promise<UserCredential | null> | null = null;

export function googleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    hd: "targetbay.com",
    prompt: "select_account",
  });
  return provider;
}

export function consumeGoogleRedirectResult(auth: Auth): Promise<UserCredential | null> {
  if (!redirectResult) redirectResult = getRedirectResult(auth);
  return redirectResult;
}

export function googleSignInError(error: unknown, _usingEmulators = false): string {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: string }).code) : "";
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message?: string }).message) : "";

  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return "Google sign-in was cancelled.";
  }
  if (code === "auth/popup-blocked") {
    return "Allow popups for BayIQ, then continue with Google.";
  }
  if (code === "auth/account-exists-with-different-credential") {
    return "This email already has a BayIQ account. Continue with the TargetBay Google account for that email.";
  }
  if (code === "auth/unauthorized-domain") {
    return "This domain is not authorized for Google sign-in.";
  }
  if (code === "auth/network-request-failed") {
    return "Could not reach Google sign-in. Check the network and try again.";
  }
  if (/inactive|disabled/i.test(message)) return INACTIVE_ACCESS_MESSAGE;
  if (/not registered|Contact the Admin/i.test(message)) return UNREGISTERED_ACCESS_MESSAGE;
  if (
    code === "auth/admin-restricted-operation"
    || /Ask an administrator|permission-denied|PERMISSION_DENIED|not authorized/i.test(message)
  ) {
    return UNAUTHORIZED_GOOGLE_MESSAGE;
  }
  if (message) return message.replace(/^Firebase:\s*/i, "").replace(/\s*\(auth\/[^)]+\)\.?$/, "");
  return "Google sign-in could not be completed.";
}

export function prefersGoogleRedirect(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 768px)").matches;
}
