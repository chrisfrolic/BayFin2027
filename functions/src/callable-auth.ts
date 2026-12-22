import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { appCheckEnforced as enforced, missingAppCheck } from "./app-check";

export const callableSecurity = {
  region: "asia-south1" as const,
  consumeAppCheckToken: true,
  enforceAppCheck: process.env.BAYIQ_ENFORCE_APP_CHECK === "true",
};

export function requireSignedIn(request: CallableRequest): string {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in required.");
  return request.auth.uid;
}

export function requireVerifiedEmail(request: CallableRequest): string {
  const uid = requireSignedIn(request);
  if (request.auth?.token.email_verified !== true) {
    throw new HttpsError("permission-denied", "Verify your TargetBay email before using BayIQ.");
  }
  return uid;
}

export function appCheckEnforced(): boolean {
  return enforced();
}

export function assertAppCheck(request: { app?: unknown }): void {
  if (missingAppCheck(request)) throw new HttpsError("failed-precondition", "App Check is required.");
}
