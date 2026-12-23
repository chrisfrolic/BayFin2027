import { describe, expect, it } from "vitest";
import { DEFAULT_MARKETING_CATEGORIES, defaultMarketingCategories, parseMarketingChannelLabel } from "./marketing";

describe("marketing defaults", () => {
  it("provides the initial marketing categories and channel aliases", () => {
    expect(DEFAULT_MARKETING_CATEGORIES).toHaveLength(13);
    expect(defaultMarketingCategories()[0]).toMatchObject({ id: "google-ads", name: "Google Ads", active: true });
    expect(parseMarketingChannelLabel("Organic Search")).toBe("organic_search");
    expect(parseMarketingChannelLabel("Meta")).toBe("facebook");
    expect(parseMarketingChannelLabel("")).toBe("other");
  });
});
