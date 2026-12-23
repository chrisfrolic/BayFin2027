import type { Category, MarketingChannel } from "./types";
import { MARKETING_CHANNELS } from "./types";

export const DEFAULT_MARKETING_CATEGORIES: { id: string; name: string; slug: string; sortOrder: number }[] = [
  { id: "google-ads", name: "Google Ads", slug: "google-ads", sortOrder: 1 },
  { id: "meta-ads", name: "Meta Ads (Facebook / Instagram)", slug: "meta-ads", sortOrder: 2 },
  { id: "linkedin-ads", name: "LinkedIn Ads", slug: "linkedin-ads", sortOrder: 3 },
  { id: "seo", name: "SEO", slug: "seo", sortOrder: 4 },
  { id: "content-marketing", name: "Content Marketing", slug: "content-marketing", sortOrder: 5 },
  { id: "influencer-marketing", name: "Influencer Marketing", slug: "influencer-marketing", sortOrder: 6 },
  { id: "affiliate-marketing", name: "Affiliate Marketing", slug: "affiliate-marketing", sortOrder: 7 },
  { id: "email-marketing", name: "Email Marketing", slug: "email-marketing", sortOrder: 8 },
  { id: "marketing-automation-tools", name: "Marketing Automation Tools", slug: "marketing-automation-tools", sortOrder: 9 },
  { id: "events-sponsorships", name: "Events & Sponsorships", slug: "events-sponsorships", sortOrder: 10 },
  { id: "creative-design", name: "Creative & Design", slug: "creative-design", sortOrder: 11 },
  { id: "agency-consulting", name: "Agency & Consulting", slug: "agency-consulting", sortOrder: 12 },
  { id: "other-marketing-costs", name: "Other Marketing Costs", slug: "other-marketing-costs", sortOrder: 13 },
];

export function defaultMarketingCategories(createdAt = "2026-12-01T00:00:00.000Z"): Category[] {
  return DEFAULT_MARKETING_CATEGORIES.map((category) => ({ ...category, active: true, createdAt }));
}

export function normalizeMarketingChannel(value: unknown): MarketingChannel {
  if (typeof value === "string" && (MARKETING_CHANNELS as readonly string[]).includes(value)) {
    return value as MarketingChannel;
  }
  const needle = String(value ?? "").trim().toLowerCase().replace(/[\s/_-]+/g, "");
  const aliases: Record<string, MarketingChannel> = {
    google: "google",
    googleads: "google",
    facebook: "facebook",
    meta: "facebook",
    instagram: "instagram",
    linkedin: "linkedin",
    youtube: "youtube",
    email: "email",
    organicsearch: "organic_search",
    organic: "organic_search",
    seo: "organic_search",
    affiliate: "affiliate",
    influencer: "influencer",
    events: "events",
    event: "events",
    other: "other",
  };
  return aliases[needle] ?? "other";
}

export function parseMarketingChannelLabel(value: string): MarketingChannel {
  const trimmed = value.trim();
  if (!trimmed) return "other";
  return normalizeMarketingChannel(trimmed);
}
