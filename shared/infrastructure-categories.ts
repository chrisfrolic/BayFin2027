import type { Category } from "./types";

export const DEFAULT_INFRASTRUCTURE_CATEGORIES: { id: string; name: string; slug: string; sortOrder: number }[] = [
  { id: "cloud-hosting", name: "Cloud Hosting", slug: "cloud-hosting", sortOrder: 1 },
  { id: "aws-services", name: "AWS Services", slug: "aws-services", sortOrder: 2 },
  { id: "firebase-services", name: "Firebase Services", slug: "firebase-services", sortOrder: 3 },
  { id: "domain-dns", name: "Domain & DNS", slug: "domain-dns", sortOrder: 4 },
  { id: "server-infrastructure-maintenance", name: "Server & Infrastructure Maintenance", slug: "server-infrastructure-maintenance", sortOrder: 5 },
  { id: "software-platform-tools", name: "Software & Platform Tools", slug: "software-platform-tools", sortOrder: 6 },
  { id: "monitoring-logging", name: "Monitoring & Logging", slug: "monitoring-logging", sortOrder: 7 },
  { id: "backup-storage", name: "Backup & Storage", slug: "backup-storage", sortOrder: 8 },
  { id: "security-compliance", name: "Security & Compliance", slug: "security-compliance", sortOrder: 9 },
  { id: "ssl-certificates", name: "SSL Certificates", slug: "ssl-certificates", sortOrder: 10 },
  { id: "cdn-bandwidth", name: "CDN & Bandwidth", slug: "cdn-bandwidth", sortOrder: 11 },
  { id: "other-infrastructure-costs", name: "Other Infrastructure Costs", slug: "other-infrastructure-costs", sortOrder: 12 },
];

/** Legacy infrastructure records keep these stored ids. Display and charts map them onto the matching default category. */
export const LEGACY_INFRA_CATEGORY_MAP: Record<string, string> = {
  aws: "aws-services",
  firebase: "firebase-services",
  hosting: "cloud-hosting",
  monitoring: "monitoring-logging",
  other: "other-infrastructure-costs",
};

export const LEGACY_INFRA_LABEL: Record<string, string> = {
  aws: "AWS",
  firebase: "Firebase",
  hosting: "Hosting",
  monitoring: "Monitoring",
  email: "Email services",
  other: "Other infrastructure",
};

export function defaultInfrastructureCategories(createdAt = "2026-12-01T00:00:00.000Z"): Category[] {
  return DEFAULT_INFRASTRUCTURE_CATEGORIES.map((category) => ({ ...category, active: true, createdAt }));
}

export function infrastructureCategoryKey(categoryId: string): string {
  return LEGACY_INFRA_CATEGORY_MAP[categoryId] ?? categoryId;
}

export function infrastructureCategoryUsageIds(categoryId: string): string[] {
  const ids = new Set<string>([categoryId, infrastructureCategoryKey(categoryId)]);
  for (const [legacy, mapped] of Object.entries(LEGACY_INFRA_CATEGORY_MAP)) {
    if (legacy === categoryId || mapped === categoryId || mapped === infrastructureCategoryKey(categoryId)) {
      ids.add(legacy);
      ids.add(mapped);
    }
  }
  return [...ids];
}

export function infrastructureCategoryLabel(
  categoryId: string,
  categories: { id: string; name: string }[],
): string {
  const exact = categories.find((category) => category.id === categoryId)?.name;
  if (exact) return exact;
  if (LEGACY_INFRA_LABEL[categoryId]) return LEGACY_INFRA_LABEL[categoryId];
  return categories.find((category) => category.id === infrastructureCategoryKey(categoryId))?.name ?? categoryId;
}

export function infrastructureCategoriesToSeed(
  existing: { id: string; name: string }[],
): { id: string; name: string; slug: string; sortOrder: number }[] {
  if (existing.length > 0) return [];
  return DEFAULT_INFRASTRUCTURE_CATEGORIES.filter((category) => {
    const name = category.name.trim().toLowerCase();
    return !existing.some((item) => item.id === category.id || item.name.trim().toLowerCase() === name);
  });
}

export function infrastructureCategoryMatches(recordCategoryId: string, filterCategoryId: string): boolean {
  if (filterCategoryId === "all") return true;
  return recordCategoryId === filterCategoryId || infrastructureCategoryKey(recordCategoryId) === infrastructureCategoryKey(filterCategoryId);
}
