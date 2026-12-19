import { describe, expect, it } from "vitest";
import { sanitizeExportValue } from "./export";

describe("spreadsheet export sanitization", () => {
  it("prefixes formula-like cells so spreadsheets treat them as text", () => {
    expect(sanitizeExportValue("=CMD()")).toBe("'=CMD()");
    expect(sanitizeExportValue("+1+1")).toBe("'+1+1");
    expect(sanitizeExportValue("-2+3")).toBe("'-2+3");
    expect(sanitizeExportValue("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeExportValue("BayEngage")).toBe("BayEngage");
    expect(sanitizeExportValue(1200)).toBe(1200);
  });
});
