import type { AiBillingPeriod, AiBillingType, AllocationMethod, CostType, EmploymentStatus, ExpenseType, LegacyInfraCategory, MarketingChannel, ProductStatus, RecurrenceStatus, Role } from "@shared/types";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  hr_finance: "HR / Finance",
  product_head: "Product Head",
  viewer: "Viewer",
};

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  active: "Active",
  development: "Development",
  paused: "Paused",
  discontinued: "Discontinued",
};

export const EXPENSE_TYPE_LABEL: Record<ExpenseType, string> = {
  direct: "Direct expense",
  shared: "Shared expense",
  company: "Company-level expense",
};

export const COST_TYPE_LABEL: Record<CostType, string> = {
  one_time: "One Time",
  recurring: "Recurring",
};

export const RECURRENCE_STATUS_LABEL: Record<RecurrenceStatus, string> = {
  active: "Active",
  paused: "Paused",
  stopped: "Stopped",
};

export const ALLOCATION_LABEL: Record<AllocationMethod, string> = {
  direct: "Direct allocation",
  percentage: "Percentage",
  equal: "Equal allocation",
  revenue: "Revenue-based",
  manual: "Manual allocation",
};

export const AI_BILLING_TYPE_LABEL: Record<AiBillingType, string> = {
  one_time: "One-Time",
  recurring: "Recurring",
  usage_based: "Usage-Based",
};

export const AI_BILLING_PERIOD_LABEL: Record<AiBillingPeriod, string> = {
  one_time: "One-Time",
  monthly: "Monthly",
  annual: "Annual",
  usage: "Usage",
};

export const MARKETING_CHANNEL_LABEL: Record<MarketingChannel, string> = {
  google: "Google",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  email: "Email",
  organic_search: "Organic Search",
  affiliate: "Affiliate",
  influencer: "Influencer",
  events: "Events",
  other: "Other",
};

export const INFRA_LABEL: Record<LegacyInfraCategory, string> = {
  aws: "AWS",
  firebase: "Firebase",
  hosting: "Hosting",
  monitoring: "Monitoring",
  email: "Email services",
  other: "Other infrastructure",
};

export const EMPLOYMENT_LABEL: Record<EmploymentStatus, string> = {
  active: "Active",
  inactive: "Inactive",
};

export function categoryLabel(categoryId: string, names: Map<string, string>): string {
  if (categoryId === "employee_costs") return "Employee Costs";
  if (categoryId === "infrastructure") return "Infrastructure";
  if (categoryId === "marketing_costs") return "Marketing Costs";
  if (categoryId === "ai_costs") return "AI Costs";
  return names.get(categoryId) ?? categoryId;
}

export function infraGroup(category: string): "aws" | "firebase" | "hosting" | "other" {
  if (category === "aws" || category === "aws-services") return "aws";
  if (category === "firebase" || category === "firebase-services") return "firebase";
  if (category === "hosting" || category === "cloud-hosting") return "hosting";
  return "other";
}
