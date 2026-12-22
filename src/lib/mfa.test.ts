import { describe, expect, it } from "vitest";
import { isMultiFactorError } from "./mfa";

describe("MFA helpers", () => {
  it("detects the Firebase MFA challenge error", () => {
    expect(isMultiFactorError({ code: "auth/multi-factor-auth-required" })).toBe(true);
    expect(isMultiFactorError({ code: "auth/wrong-password" })).toBe(false);
  });
});
