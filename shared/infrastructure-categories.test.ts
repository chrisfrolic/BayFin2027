import { describe, expect, it } from "vitest";
import {
  DEFAULT_INFRASTRUCTURE_CATEGORIES,
  infrastructureCategoriesToSeed,
  infrastructureCategoryKey,
  infrastructureCategoryLabel,
  infrastructureCategoryMatches,
  infrastructureCategoryUsageIds,
} from "./infrastructure-categories";

describe("infrastructure categories", () => {
  it("defines the twelve default infrastructure categories", () => {
    expect(DEFAULT_INFRASTRUCTURE_CATEGORIES.map((category) => category.name)).toEqual([
      "Cloud Hosting",
      "AWS Services",
      "Firebase Services",
      "Domain & DNS",
      "Server & Infrastructure Maintenance",
      "Software & Platform Tools",
      "Monitoring & Logging",
      "Backup & Storage",
      "Security & Compliance",
      "SSL Certificates",
      "CDN & Bandwidth",
      "Other Infrastructure Costs",
    ]);
  });

  it("seeds defaults only when the infrastructure category list is empty", () => {
    expect(infrastructureCategoriesToSeed([])).toHaveLength(12);
    expect(infrastructureCategoriesToSeed([{ id: "cloud-hosting", name: "Cloud Hosting" }])).toEqual([]);
  });

  it("maps legacy stored ids onto the matching default category without changing the stored value", () => {
    expect(infrastructureCategoryKey("aws")).toBe("aws-services");
    expect(infrastructureCategoryKey("hosting")).toBe("cloud-hosting");
    expect(infrastructureCategoryLabel("aws", DEFAULT_INFRASTRUCTURE_CATEGORIES)).toBe("AWS");
    expect(infrastructureCategoryLabel("aws-services", DEFAULT_INFRASTRUCTURE_CATEGORIES)).toBe("AWS Services");
    expect(infrastructureCategoryLabel("email", DEFAULT_INFRASTRUCTURE_CATEGORIES)).toBe("Email services");
    expect(infrastructureCategoryMatches("aws", "aws-services")).toBe(true);
    expect(infrastructureCategoryUsageIds("aws-services")).toEqual(expect.arrayContaining(["aws", "aws-services"]));
  });
});
