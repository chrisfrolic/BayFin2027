export const ROLES = ["admin", "hr_finance", "product_manager", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PRODUCT_STATUSES = ["active", "development", "paused", "discontinued"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const EXPENSE_TYPES = ["direct", "shared", "company"] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const ALLOCATION_METHODS = ["direct", "percentage", "equal", "revenue", "manual"] as const;
export type AllocationMethod = (typeof ALLOCATION_METHODS)[number];

export const RECORD_STATUSES = ["posted", "void"] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "CAD", "AUD"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const INFRA_CATEGORIES = ["aws", "firebase", "hosting", "monitoring", "email", "other"] as const;
export type InfraCategory = (typeof INFRA_CATEGORIES)[number];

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
  percentBps: number;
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

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  productIds: string[];
  companyAccess: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  companyName: string;
  defaultCurrency: string;
  financialYearStartMonth: number;
  sampleData: boolean;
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
