import { describe, expect, it } from "vitest";
import { aiCostTypeFromBilling, aiProviderFormOptions, defaultAiCategories, normalizeAiBillingPeriod, normalizeAiBillingType, normalizeAiProvider } from "./ai-costs";
import { AI_PROVIDERS } from "./types";

describe("AI cost helpers", () => {
  it("seeds the dedicated AI categories", () => {
    expect(defaultAiCategories().map((category) => category.name)).toEqual([
      "AI Subscriptions",
      "AI API Usage",
      "AI Model Usage",
      "AI Agents & Automation",
      "AI Infrastructure",
      "AI Development Tools",
      "AI Data & Storage",
      "AI Consulting",
      "Other AI Costs",
    ]);
  });

  it("keeps custom providers and maps billing types without generating usage-based months", () => {
    expect(normalizeAiProvider("openai")).toBe("OpenAI");
    expect(normalizeAiProvider("  Custom Lab  ")).toBe("Custom Lab");
    expect(normalizeAiBillingType("usage_based")).toBe("usage_based");
    expect(aiCostTypeFromBilling("recurring")).toBe("recurring");
    expect(aiCostTypeFromBilling("usage_based")).toBe("one_time");
    expect(aiCostTypeFromBilling("one_time")).toBe("one_time");
    expect(normalizeAiBillingPeriod("", "usage_based")).toBe("usage");
    expect(normalizeAiBillingPeriod("", "recurring")).toBe("monthly");
  });

  it("keeps listed providers on the form and preserves an existing custom provider option", () => {
    expect(aiProviderFormOptions()).toEqual([...AI_PROVIDERS]);
    expect(aiProviderFormOptions("OpenAI")).toEqual([...AI_PROVIDERS]);
    expect(aiProviderFormOptions("Custom Lab")).toEqual([...AI_PROVIDERS, "Custom Lab"]);
  });
});
