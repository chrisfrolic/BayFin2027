export const ROLES = ["admin", "hr_finance", "product_head", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/** Existing Product Manager accounts keep the same access under the Product Head name. */
export function normalizeRole(role: string): Role {
  if (role === "product_manager" || role === "product_head") return "product_head";
  if (role === "admin" || role === "hr_finance" || role === "viewer") return role;
  return "viewer";
}

export const PRODUCT_STATUSES = ["active", "development", "paused", "discontinued"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const EXPENSE_TYPES = ["direct", "shared", "company"] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const COST_TYPES = ["one_time", "recurring"] as const;
export type CostType = (typeof COST_TYPES)[number];

export const RECURRENCE_STATUSES = ["active", "paused", "stopped"] as const;
export type RecurrenceStatus = (typeof RECURRENCE_STATUSES)[number];

export interface ExpenseSeriesTemplate {
  name: string;
  categoryId: string;
  amountMinor: number;
  currency: string;
  vendor: string;
  description: string;
  notes: string;
  expenseType: ExpenseType;
  allocationMethod: AllocationMethod;
  allocations: AllocationSlice[];
  transactionDay: number;
}

export const ALLOCATION_METHODS = ["direct", "percentage", "equal", "revenue", "manual"] as const;
export type AllocationMethod = (typeof ALLOCATION_METHODS)[number];

export const RECORD_STATUSES = ["posted", "void"] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "CAD", "AUD"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const INFRA_CATEGORIES = ["aws", "firebase", "hosting", "monitoring", "email", "other"] as const;
export type LegacyInfraCategory = (typeof INFRA_CATEGORIES)[number];
/** Stored infrastructure category id. Legacy records keep aws, firebase, hosting, monitoring, email, and other. */
export type InfraCategory = string;

export const MARKETING_CHANNELS = ["google", "facebook", "instagram", "linkedin", "youtube", "email", "organic_search", "affiliate", "influencer", "events", "other"] as const;
export type MarketingChannel = (typeof MARKETING_CHANNELS)[number];

export const AI_PROVIDERS = ["OpenAI", "Anthropic", "Google", "Microsoft", "AWS", "Other"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_BILLING_TYPES = ["one_time", "recurring", "usage_based"] as const;
export type AiBillingType = (typeof AI_BILLING_TYPES)[number];

export const AI_BILLING_PERIODS = ["one_time", "monthly", "annual", "usage"] as const;
export type AiBillingPeriod = (typeof AI_BILLING_PERIODS)[number];

export const MARKETING_EXPENSE_TYPES = ["direct", "shared", "company"] as const;
export type MarketingExpenseType = (typeof MARKETING_EXPENSE_TYPES)[number];

export const EMPLOYMENT_STATUSES = ["active", "inactive"] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export interface AllocationSlice {
  productId: string;
  percentBps: number;
  amountMinor: number;
}

export interface Product {
  id: string;
  name: string;
  code: string;
  description: string;
  status: ProductStatus;
  logoUrl: string;
  manager: string;
  launchDate: string;
  website: string;
  archived: boolean;
  illustrative: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface RevenueRecord {
  id: string;
  productId: string;
  categoryId: string;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  description: string;
  referenceNumber: string;
  illustrative: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: RecordStatus;
}

export interface ExpenseRecord {
  id: string;
  name: string;
  categoryId: string;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  vendor: string;
  productId: string | null;
  productIds: string[];
  description: string;
  expenseType: ExpenseType;
  allocationMethod: AllocationMethod;
  allocations: AllocationSlice[];
  allocationTotalMinor: number;
  lineIds: string[];
  notes: string;
  illustrative: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: RecordStatus;
  costType?: CostType;
  recurrenceStartMonth?: string;
  recurrenceEndDate?: string;
  recurrenceStatus?: RecurrenceStatus | "";
  recurrenceResumeMonth?: string;
  recurringSourceId?: string;
  monthOverride?: boolean;
  series?: ExpenseSeriesTemplate;
}

export interface ExpenseLine {
  id: string;
  expenseId: string;
  productId: string;
  categoryId: string;
  name: string;
  amountMinor: number;
  totalAmountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  vendor: string;
  description: string;
  illustrative: boolean;
  status: RecordStatus;
  costType?: CostType;
}

export interface MarketingCostRecord extends ExpenseRecord {
  channel: MarketingChannel;
  campaignName: string;
}

export interface MarketingCostLine extends ExpenseLine {
  marketingCostId: string;
  channel: MarketingChannel;
  campaignName: string;
}

export interface AiCostRecord extends ExpenseRecord {
  provider: string;
  platformName: string;
  billingType: AiBillingType;
  billingPeriod: AiBillingPeriod;
}

export interface AiCostLine extends ExpenseLine {
  aiCostId: string;
  provider: string;
  platformName: string;
  billingType: AiBillingType;
  billingPeriod: AiBillingPeriod;
}

export interface Employee {
  id: string;
  employeeCode: string;
  name: string;
  designation: string;
  team: string;
  employmentStatus: EmploymentStatus;
  joiningDate: string;
  monthlyCostMinor: number;
  currency: string;
  productIds?: string[];
  illustrative: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface CommonEmployeeCost {
  id: string;
  teamId: string;
  financialPeriod: string;
  currency: string;
  name: string;
  headcount: number;
  unitCostMinor: number;
  monthlyCostMinor: number;
  allocations: AllocationSlice[];
  allocationTotalMinor: number;
  productIds: string[];
  illustrative: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface EmployeeAllocation {
  id: string;
  employeeId: string;
  financialPeriod: string;
  currency: string;
  monthlyCostMinor: number;
  allocations: AllocationSlice[];
  allocationTotalMinor: number;
  productIds?: string[];
  illustrative: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

/** Product-scoped share of an employee cost. Does not include the employee's total salary. */
export interface EmployeeCostLine {
  id: string;
  allocationId: string;
  employeeId: string;
  productId: string;
  employeeCode: string;
  name: string;
  designation: string;
  team: string;
  employmentStatus: EmploymentStatus;
  financialPeriod: string;
  currency: string;
  amountMinor: number;
  /** Present only on legacy share documents. New writes omit this field so salary cannot be inferred. */
  percentBps?: number;
  illustrative: boolean;
  status: RecordStatus;
}

export interface InfrastructureCost {
  id: string;
  name: string;
  infraCategory: InfraCategory;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  vendor: string;
  description: string;
  allocationMethod: AllocationMethod;
  allocations: AllocationSlice[];
  allocationTotalMinor: number;
  productIds: string[];
  lineIds: string[];
  notes: string;
  illustrative: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: RecordStatus;
}

export interface InfrastructureLine {
  id: string;
  infrastructureId: string;
  productId: string;
  infraCategory: InfraCategory;
  name: string;
  amountMinor: number;
  totalAmountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  vendor: string;
  description: string;
  illustrative: boolean;
  status: RecordStatus;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  active: boolean;
  createdAt: string;
}

export const ACCOUNT_STATUSES = ["active", "inactive"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  productIds: string[];
  companyAccess: boolean;
  disabled?: boolean;
  status?: AccountStatus;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  productIds: string[];
  status: AccountStatus;
  uid: string | null;
  lastLoginAt: string | null;
  companyAccess: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface AppSettings {
  companyName: string;
  defaultCurrency: string;
  financialYearStartMonth: number;
  sampleData: boolean;
  closedThroughPeriod?: string;
}

export interface CategoryAmount {
  categoryId: string;
  amountMinor: number;
}

export interface InfraAmount {
  category: string;
  amountMinor: number;
}

export interface ProductFigures {
  productId: string;
  revenueMinor: number;
  expenseMinor: number;
  employeeCostMinor: number;
  infrastructureCostMinor: number;
  marketingCostMinor: number;
  aiCostMinor: number;
  otherExpenseMinor: number;
  netContributionMinor: number;
  marginBps: number | null;
  expenseRatioBps: number | null;
  revenueContributionBps: number | null;
  expenseByCategory: CategoryAmount[];
  infraByCategory: InfraAmount[];
}

export interface FinancialSummary {
  id: string;
  currency: string;
  financialPeriod: string;
  scope: "company" | "product";
  productId: string | null;
  revenueMinor: number;
  expenseMinor: number;
  employeeCostMinor: number;
  infrastructureCostMinor: number;
  marketingCostMinor: number;
  aiCostMinor: number;
  otherExpenseMinor: number;
  unallocatedExpenseMinor: number;
  netContributionMinor: number;
  marginBps: number | null;
  expenseRatioBps: number | null;
  activeProductCount: number;
  employeeCount: number;
  activeEmployeeCount: number;
  totalEmployeeCostMinor: number;
  allocatedEmployeeCostMinor: number;
  unallocatedEmployeeCostMinor: number;
  allocationCompletionBps: number | null;
  infraByCategory: InfraAmount[];
  expenseByCategory: CategoryAmount[];
  products: ProductFigures[];
  reconciliationWarnings: string[];
  illustrative: boolean;
  updatedAt: string;
}
