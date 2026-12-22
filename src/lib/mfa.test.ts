import { describe, expect, it } from "vitest";
import { isMultiFactorError, privilegedRole } from "./mfa";

describe("MFA helpers", () => {
  it("treats admin and finance as privileged", () => {
    expect(privilegedRole("admin")).toBe(true);
    expect(privilegedRole("hr_finance")).toBe(true);
    expect(privilegedRole("product_head")).toBe(false);
    expect(privilegedRole("viewer")).toBe(false);
  });

  it("detects the Firebase MFA challenge error", () => {
    expect(isMultiFactorError({ code: "auth/multi-factor-auth-required" })).toBe(true);
    expect(isMultiFactorError({ code: "auth/wrong-password" })).toBe(false);
  });
});
