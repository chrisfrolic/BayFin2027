import { describe, expect, it } from "vitest";
import { appCheckEnforced, missingAppCheck } from "./app-check";

describe("App Check enforcement helper", () => {
  it("does not reject missing tokens while enforcement is off", () => {
    expect(appCheckEnforced({})).toBe(false);
    expect(missingAppCheck({}, {})).toBe(false);
  });

  it("rejects missing tokens when enforcement is enabled", () => {
    const env = { BAYIQ_ENFORCE_APP_CHECK: "true" };
    expect(appCheckEnforced(env)).toBe(true);
    expect(missingAppCheck({}, env)).toBe(true);
    expect(missingAppCheck({ app: { appId: "bayiq" } }, env)).toBe(false);
  });
});
