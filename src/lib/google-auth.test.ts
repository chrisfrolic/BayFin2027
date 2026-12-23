import { describe, expect, it } from "vitest";
import { UNREGISTERED_ACCESS_MESSAGE } from "@shared/user-management";
import { googleSignInError, UNAUTHORIZED_GOOGLE_MESSAGE } from "./google-auth";

describe("Google sign-in errors", () => {
  it("explains a cancelled popup", () => {
    expect(googleSignInError({ code: "auth/popup-closed-by-user" }, false)).toBe("Google sign-in was cancelled.");
  });

  it("keeps the unregistered access message from user management", () => {
    expect(googleSignInError(new Error("This email is not registered in BayIQ. Contact the Admin."), false)).toBe(UNREGISTERED_ACCESS_MESSAGE);
  });

  it("explains a duplicate credential conflict", () => {
    expect(googleSignInError({ code: "auth/account-exists-with-different-credential" }, false)).toContain("TargetBay Google account");
  });

  it("shows a clear denial when a Google account is blocked", () => {
    expect(googleSignInError({ code: "auth/admin-restricted-operation", message: "Firebase: Error (auth/admin-restricted-operation)." }, true)).toBe(UNAUTHORIZED_GOOGLE_MESSAGE);
    expect(googleSignInError(new Error("Ask an administrator to create a TargetBay account."), true)).toBe(UNAUTHORIZED_GOOGLE_MESSAGE);
  });
});
