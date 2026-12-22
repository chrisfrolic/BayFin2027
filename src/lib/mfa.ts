import {
  TotpMultiFactorGenerator,
  getMultiFactorResolver,
  type MultiFactorError,
  type MultiFactorResolver,
} from "firebase/auth";
import { auth } from "@/lib/firebase";

export function isMultiFactorError(error: unknown): error is MultiFactorError {
  return typeof error === "object" && error != null && "code" in error && (error as { code?: string }).code === "auth/multi-factor-auth-required";
}

export function resolverFor(error: MultiFactorError): MultiFactorResolver {
  if (!auth) throw new Error("Firebase Auth is not configured.");
  return getMultiFactorResolver(auth, error);
}

export async function finishTotpSignIn(resolver: MultiFactorResolver, code: string): Promise<void> {
  const hint = resolver.hints.find((item) => item.factorId === TotpMultiFactorGenerator.FACTOR_ID) ?? resolver.hints[0];
  if (!hint) throw new Error("No second factor is enrolled for this account.");
  await resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code.trim()));
}

export function mfaErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: string }).code) : "";
  if (code === "auth/invalid-verification-code" || code === "auth/invalid-multi-factor-session") {
    return "That authenticator code is not valid. Try the current code.";
  }
  if (code === "auth/unsupported-first-factor" || code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation") {
    return "Multi-factor authentication is not enabled for this Firebase project yet. Ask an administrator to enable Identity Platform TOTP.";
  }
  if (code === "auth/requires-recent-login") {
    return "Sign in again to continue.";
  }
  if (error instanceof Error) return error.message;
  return "Multi-factor authentication could not be completed.";
}
