import type { AiBillingPeriod, AiBillingType, AiProvider, Category } from "./types";
import { AI_BILLING_PERIODS, AI_BILLING_TYPES, AI_PROVIDERS } from "./types";

export const DEFAULT_AI_CATEGORIES: { id: string; name: string; slug: string; sortOrder: number }[] = [
  { id: "ai-subscriptions", name: "AI Subscriptions", slug: "ai-subscriptions", sortOrder: 1 },
  { id: "ai-api-usage", name: "AI API Usage", slug: "ai-api-usage", sortOrder: 2 },
  { id: "ai-model-usage", name: "AI Model Usage", slug: "ai-model-usage", sortOrder: 3 },
  { id: "ai-agents-automation", name: "AI Agents & Automation", slug: "ai-agents-automation", sortOrder: 4 },
  { id: "ai-infrastructure", name: "AI Infrastructure", slug: "ai-infrastructure", sortOrder: 5 },
  { id: "ai-development-tools", name: "AI Development Tools", slug: "ai-development-tools", sortOrder: 6 },
  { id: "ai-data-storage", name: "AI Data & Storage", slug: "ai-data-storage", sortOrder: 7 },
  { id: "ai-consulting", name: "AI Consulting", slug: "ai-consulting", sortOrder: 8 },
  { id: "other-ai-costs", name: "Other AI Costs", slug: "other-ai-costs", sortOrder: 9 },
];

export function defaultAiCategories(createdAt = "2026-12-01T00:00:00.000Z"): Category[] {
  return DEFAULT_AI_CATEGORIES.map((category) => ({ ...category, active: true, createdAt }));
}

export function normalizeAiProvider(value: unknown): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "Other";
  const match = AI_PROVIDERS.find((provider) => provider.toLowerCase() === trimmed.toLowerCase());
  return match ?? trimmed.slice(0, 80);
}

export function isKnownAiProvider(value: string): value is AiProvider {
  return (AI_PROVIDERS as readonly string[]).includes(value);
}

/** Dropdown options for the AI Costs form. Existing custom providers stay selectable so edits do not rewrite them. */
export function aiProviderFormOptions(current?: string | null): string[] {
  const options: string[] = [...AI_PROVIDERS];
  const provider = current == null || String(current).trim() === "" ? "" : normalizeAiProvider(current);
  if (provider && !options.includes(provider)) options.push(provider);
  return options;
}

export function normalizeAiBillingType(value: unknown): AiBillingType {
  return typeof value === "string" && (AI_BILLING_TYPES as readonly string[]).includes(value) ? (value as AiBillingType) : "one_time";
}

export function normalizeAiBillingPeriod(value: unknown, billingType: AiBillingType): AiBillingPeriod {
  if (typeof value === "string" && (AI_BILLING_PERIODS as readonly string[]).includes(value)) return value as AiBillingPeriod;
  if (billingType === "usage_based") return "usage";
  if (billingType === "recurring") return "monthly";
  return "one_time";
}

export function aiCostTypeFromBilling(billingType: AiBillingType): "one_time" | "recurring" {
  return billingType === "recurring" ? "recurring" : "one_time";
}
