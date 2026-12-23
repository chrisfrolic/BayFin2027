import { parseCostTypeLabel } from "./recurring-expenses";
import { prepareAllocation } from "./finance";
import { parseMarketingChannelLabel } from "./marketing";
import { parseMoneyToMinor } from "./money";
import { CURRENCIES, type AllocationSlice, type Category, type CostType, type ExpenseRecord, type MarketingChannel, type MarketingCostRecord, type Product, type RecordStatus, type RevenueRecord } from "./types";

export interface ImportFilters {
  period: string;
  currency: string;
  productId: string;
  allowedProductIds?: string[];
}

export interface RevenueImportRow {
  rowNumber: number;
  productId: string;
  categoryId: string;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  description: string;
  referenceNumber: string;
  status: RecordStatus;
}

export interface ExpenseImportRow {
  rowNumber: number;
  name: string;
  categoryId: string;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  financialPeriod: string;
  vendor: string;
  description: string;
  notes: string;
  expenseType: "direct" | "shared" | "company";
  allocationMethod: "direct" | "percentage" | "equal";
  allocations: AllocationSlice[];
  status: RecordStatus;
  costType: CostType;
  recurrenceStartMonth: string;
  recurrenceEndDate: string;
  recurrenceStatus: "" | "active" | "paused" | "stopped";
}

export interface MarketingImportRow extends ExpenseImportRow {
  channel: MarketingChannel;
  campaignName: string;
  expenseType: "direct" | "shared";
}

function headerKey(key: string): string {
  return key.replace(/^\uFEFF/, "").replace(/\u00a0/g, " ").trim().toLowerCase().replace(/[\s/_-]+/g, "");
}

export function normalizeFinanceImportRecord(row: Record<string, unknown>): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      normalized[headerKey(key)] = value.toISOString().slice(0, 10);
      continue;
    }
    normalized[headerKey(key)] = String(value ?? "").trim();
  }
  return normalized;
}

function field(row: Record<string, string>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[headerKey(key)];
    if (value) return value;
  }
  return "";
}

function excelSerialToIso(value: string): string | null {
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const serial = Number(value);
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000;
  return new Date(utc).toISOString().slice(0, 10);
}

export function normalizeImportDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const serial = excelSerialToIso(trimmed);
  if (serial) return serial;
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  throw new Error("Date must be YYYY-MM-DD.");
}

function normalizePeriod(value: string, date: string, selectedPeriod: string): string {
  const trimmed = value.trim();
  const period = trimmed
    ? (/^\d{4}-\d{2}$/.test(trimmed) ? trimmed : (() => { throw new Error("Month must be YYYY-MM."); })())
    : date.slice(0, 7);
  if (period !== selectedPeriod) throw new Error(`Month must match the selected period ${selectedPeriod}.`);
  if (date && date.slice(0, 7) !== period) throw new Error("Date must fall in the selected month.");
  return period;
}

function resolveProduct(value: string, products: Product[]): Product {
  const needle = value.trim().toLowerCase();
  const product = products.find((item) => !item.archived && (item.id === value.trim() || item.name.toLowerCase() === needle || item.code.toLowerCase() === needle));
  if (!product) throw new Error(`Unknown product "${value}".`);
  return product;
}

function resolveCategory(value: string, categories: Category[]): Category {
  const needle = value.trim().toLowerCase();
  const category = categories.find((item) => item.active && (item.id === value.trim() || item.name.toLowerCase() === needle || item.slug.toLowerCase() === needle));
  if (!category) throw new Error(`Unknown category "${value}".`);
  return category;
}

function normalizeStatus(value: string): RecordStatus {
  const status = value.trim().toLowerCase();
  if (!status || ["posted", "paid", "active", "complete", "completed"].includes(status)) return "posted";
  if (["void", "removed", "cancelled", "canceled"].includes(status)) return "void";
  throw new Error("Status must be posted or void.");
}

function normalizeCurrency(value: string, fallback: string): string {
  const currency = (value || fallback).toUpperCase();
  if (!CURRENCIES.includes(currency as (typeof CURRENCIES)[number])) throw new Error("Currency must be a supported 3-letter code.");
  return currency;
}

function parseExpenseAllocations(productValue: string, allocationsValue: string, amountMinor: number, products: Product[]): Pick<ExpenseImportRow, "expenseType" | "allocationMethod" | "allocations"> {
  const allocationText = allocationsValue || (/%/.test(productValue) ? productValue : "");
  if (allocationText) {
    const rows = allocationText.split(/[;|]/).map((part) => part.trim()).filter(Boolean).map((part) => {
      const match = part.match(/^(.+?)[\s:]+(\d+(?:\.\d{1,2})?)\s*%?$/);
      if (!match) throw new Error(`Could not read allocation "${part}". Use Product 50%.`);
      return { productId: resolveProduct(match[1], products).id, percentBps: Math.round(Number(match[2]) * 100) };
    });
    return { expenseType: "shared", allocationMethod: "percentage", allocations: prepareAllocation({ amountMinor, method: "percentage", rows }) };
  }
  if (productValue.includes(",")) {
    const ids = productValue.split(",").map((part) => resolveProduct(part, products).id);
    return { expenseType: "shared", allocationMethod: "equal", allocations: prepareAllocation({ amountMinor, method: "equal", rows: ids.map((productId) => ({ productId })) }) };
  }
  if (productValue) {
    const productId = resolveProduct(productValue, products).id;
    return { expenseType: "direct", allocationMethod: "direct", allocations: prepareAllocation({ amountMinor, method: "direct", rows: [{ productId }] }) };
  }
  return { expenseType: "company", allocationMethod: "equal", allocations: [] };
}

export function parseRevenueImportRows(
  rows: Record<string, unknown>[],
  products: Product[],
  categories: Category[],
  filters: ImportFilters,
): { records: RevenueImportRow[]; errors: string[] } {
  const records: RevenueImportRow[] = [];
  const errors: string[] = [];
  rows.forEach((raw, index) => {
    const rowNumber = index + 2;
    try {
      const row = normalizeFinanceImportRecord(raw);
      const date = normalizeImportDate(field(row, "date", "transactionDate", "revenuedate"));
      const month = field(row, "month", "financialPeriod", "period");
      if (!date && !month) throw new Error("Enter a date or month.");
      const transactionDate = date || `${month}-01`;
      const financialPeriod = normalizePeriod(month, transactionDate, filters.period);
      const product = resolveProduct(field(row, "product"), products);
      if (filters.allowedProductIds && !filters.allowedProductIds.includes(product.id)) throw new Error("Product is outside your assigned products.");
      if (filters.productId !== "all" && product.id !== filters.productId) throw new Error("Product must match the selected product filter.");
      const category = resolveCategory(field(row, "revenuecategory", "category"), categories);
      const amountMinor = parseMoneyToMinor(field(row, "amount"));
      if (amountMinor === 0) throw new Error("Amount cannot be zero. Use a negative amount for a refund.");
      const description = field(row, "description");
      const source = field(row, "revenuesource", "source", "reference", "referencenumber");
      if (description.length > 500) throw new Error("Description must be 500 characters or fewer.");
      if (source.length > 60) throw new Error("Revenue source must be 60 characters or fewer.");
      records.push({
        rowNumber,
        productId: product.id,
        categoryId: category.id,
        amountMinor,
        currency: normalizeCurrency(field(row, "currency"), filters.currency),
        transactionDate,
        financialPeriod,
        description,
        referenceNumber: source,
        status: normalizeStatus(field(row, "status")),
      });
    } catch (error) {
      errors.push(`Row ${rowNumber}: ${error instanceof Error ? error.message : "Invalid revenue row."}`);
    }
  });
  return { records, errors };
}

export function parseExpenseImportRows(
  rows: Record<string, unknown>[],
  products: Product[],
  categories: Category[],
  filters: ImportFilters,
): { records: ExpenseImportRow[]; errors: string[] } {
  const records: ExpenseImportRow[] = [];
  const errors: string[] = [];
  rows.forEach((raw, index) => {
    const rowNumber = index + 2;
    try {
      const row = normalizeFinanceImportRecord(raw);
      const date = normalizeImportDate(field(row, "date", "transactionDate", "expensedate"));
      const month = field(row, "month", "financialPeriod", "period");
      if (!date && !month) throw new Error("Enter a date or month.");
      const transactionDate = date || `${month}-01`;
      const financialPeriod = normalizePeriod(month, transactionDate, filters.period);
      const category = resolveCategory(field(row, "expensecategory", "category"), categories);
      const amountMinor = parseMoneyToMinor(field(row, "amount"));
      if (amountMinor === 0) throw new Error("Amount cannot be zero.");
      const vendor = field(row, "vendor");
      const description = field(row, "description");
      const subcategory = field(row, "expensesubcategory", "subcategory");
      const name = field(row, "name", "expensename") || description || [category.name, vendor].filter(Boolean).join(" · ");
      if (name.length < 2 || name.length > 120) throw new Error("Enter an expense name or description.");
      if (vendor.length > 120) throw new Error("Vendor must be 120 characters or fewer.");
      if (description.length > 500) throw new Error("Description must be 500 characters or fewer.");
      const notes = [field(row, "notes"), subcategory ? `Subcategory: ${subcategory}` : ""].filter(Boolean).join(" · ");
      if (notes.length > 500) throw new Error("Notes must be 500 characters or fewer.");
      const split = parseExpenseAllocations(field(row, "product"), field(row, "allocations"), amountMinor, products);
      if (filters.allowedProductIds && (split.allocations.length === 0 || split.allocations.some((slice) => !filters.allowedProductIds?.includes(slice.productId)))) {
        throw new Error("Allocate this expense only to your assigned products.");
      }
      if (filters.productId !== "all" && split.allocations.length > 0 && !split.allocations.some((slice) => slice.productId === filters.productId)) {
        throw new Error("Product must match the selected product filter.");
      }
      if (filters.productId !== "all" && split.allocations.length === 0) throw new Error("Company expenses can be imported only when All products is selected.");
      const costType = parseCostTypeLabel(field(row, "costtype", "cost type"));
      const endDate = field(row, "recurrenceenddate", "enddate");
      if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error("Recurrence end date must be YYYY-MM-DD.");
      records.push({
        rowNumber,
        name,
        categoryId: category.id,
        amountMinor,
        currency: normalizeCurrency(field(row, "currency"), filters.currency),
        transactionDate,
        financialPeriod,
        vendor,
        description,
        notes,
        status: normalizeStatus(field(row, "paymentstatus", "status")),
        costType,
        recurrenceStartMonth: costType === "recurring" ? financialPeriod : "",
        recurrenceEndDate: costType === "recurring" ? endDate : "",
        recurrenceStatus: costType === "recurring" ? "active" : "",
        ...split,
      });
    } catch (error) {
      errors.push(`Row ${rowNumber}: ${error instanceof Error ? error.message : "Invalid expense row."}`);
    }
  });
  return { records, errors };
}

export function parseMarketingImportRows(
  rows: Record<string, unknown>[],
  products: Product[],
  categories: Category[],
  filters: ImportFilters,
): { records: MarketingImportRow[]; errors: string[] } {
  const records: MarketingImportRow[] = [];
  const errors: string[] = [];
  rows.forEach((raw, index) => {
    const rowNumber = index + 2;
    try {
      const row = normalizeFinanceImportRecord(raw);
      const date = normalizeImportDate(field(row, "date", "transactionDate", "expensedate", "marketingdate"));
      const month = field(row, "month", "financialPeriod", "period");
      if (!date && !month) throw new Error("Enter a date or month.");
      const transactionDate = date || `${month}-01`;
      const financialPeriod = normalizePeriod(month, transactionDate, filters.period);
      const category = resolveCategory(field(row, "marketingcategory", "expensecategory", "category"), categories);
      const amountMinor = parseMoneyToMinor(field(row, "amount"));
      if (amountMinor === 0) throw new Error("Amount cannot be zero.");
      const vendor = field(row, "vendor", "agency", "vendoragency");
      const description = field(row, "description");
      const campaignName = field(row, "campaign", "campaignname");
      const name = field(row, "name", "marketingexpensename", "expensename", "campaign", "campaignname") || description || [category.name, vendor].filter(Boolean).join(" · ");
      if (name.length < 2 || name.length > 120) throw new Error("Enter a marketing expense name or description.");
      if (vendor.length > 120) throw new Error("Vendor must be 120 characters or fewer.");
      if (description.length > 500) throw new Error("Description must be 500 characters or fewer.");
      if (campaignName.length > 120) throw new Error("Campaign name must be 120 characters or fewer.");
      const notes = field(row, "notes");
      if (notes.length > 500) throw new Error("Notes must be 500 characters or fewer.");
      const split = parseExpenseAllocations(field(row, "product"), field(row, "allocations"), amountMinor, products);
      if (split.expenseType === "company" || split.allocations.length === 0) throw new Error("Allocate this marketing cost to one or more products.");
      if (filters.allowedProductIds && split.allocations.some((slice) => !filters.allowedProductIds?.includes(slice.productId))) {
        throw new Error("Allocate this marketing cost only to your assigned products.");
      }
      if (filters.productId !== "all" && !split.allocations.some((slice) => slice.productId === filters.productId)) {
        throw new Error("Product must match the selected product filter.");
      }
      const costType = parseCostTypeLabel(field(row, "costtype", "cost type"));
      const endDate = field(row, "recurrenceenddate", "enddate");
      if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error("Recurrence end date must be YYYY-MM-DD.");
      records.push({
        rowNumber,
        name,
        categoryId: category.id,
        amountMinor,
        currency: normalizeCurrency(field(row, "currency"), filters.currency),
        transactionDate,
        financialPeriod,
        vendor,
        description,
        notes,
        status: normalizeStatus(field(row, "paymentstatus", "status")),
        costType,
        recurrenceStartMonth: costType === "recurring" ? financialPeriod : "",
        recurrenceEndDate: costType === "recurring" ? endDate : "",
        recurrenceStatus: costType === "recurring" ? "active" : "",
        channel: parseMarketingChannelLabel(field(row, "channel", "marketingchannel")),
        campaignName: campaignName || name,
        expenseType: split.expenseType === "direct" ? "direct" : "shared",
        allocationMethod: split.allocationMethod,
        allocations: split.allocations,
      });
    } catch (error) {
      errors.push(`Row ${rowNumber}: ${error instanceof Error ? error.message : "Invalid marketing cost row."}`);
    }
  });
  return { records, errors };
}

export function revenueImportKey(record: Pick<RevenueRecord, "productId" | "categoryId" | "transactionDate" | "amountMinor" | "currency" | "description" | "referenceNumber" | "status">): string {
  return [record.productId, record.categoryId, record.transactionDate, record.amountMinor, record.currency, record.description.trim().toLowerCase(), record.referenceNumber.trim().toLowerCase(), record.status].join("|");
}

export function expenseImportKey(record: Pick<ExpenseRecord, "name" | "categoryId" | "transactionDate" | "amountMinor" | "currency" | "vendor" | "productIds" | "status">): string {
  return [record.name.trim().toLowerCase(), record.categoryId, record.transactionDate, record.amountMinor, record.currency, record.vendor.trim().toLowerCase(), [...record.productIds].sort().join(","), record.status].join("|");
}

export function marketingImportKey(record: Pick<MarketingCostRecord, "name" | "categoryId" | "transactionDate" | "amountMinor" | "currency" | "vendor" | "productIds" | "status" | "channel" | "campaignName">): string {
  return [record.name.trim().toLowerCase(), record.categoryId, record.transactionDate, record.amountMinor, record.currency, record.vendor.trim().toLowerCase(), [...record.productIds].sort().join(","), record.status, record.channel, record.campaignName.trim().toLowerCase()].join("|");
}

export const REVENUE_TEMPLATE_ROWS = [
  { Date: "2026-12-05", Month: "2026-12", Product: "BayEngage", "Revenue Category": "Subscriptions", "Revenue Source": "INV-1001", Description: "December subscription", Amount: "1200.00", Currency: "USD", Status: "posted" },
];

export const EXPENSE_TEMPLATE_ROWS = [
  { Date: "2026-12-08", Month: "2026-12", Product: "BayEngage", "Expense Category": "Software", "Expense Subcategory": "", Vendor: "Example Vendor", "Cost Type": "One Time", Description: "Monthly tools", Amount: "250.00", Currency: "USD", "Payment Status": "posted", Allocations: "", "Recurrence End Date": "" },
  { Date: "2026-12-09", Month: "2026-12", Product: "", "Expense Category": "Software", "Expense Subcategory": "", Vendor: "Example Vendor", "Cost Type": "Recurring", Description: "Shared platform", Amount: "100.00", Currency: "USD", "Payment Status": "posted", Allocations: "BayEngage 60%; BayRewards 40%", "Recurrence End Date": "" },
];

export const MARKETING_TEMPLATE_ROWS = [
  { Date: "2026-12-08", Month: "2026-12", Product: "BayEngage", "Marketing Category": "Google Ads", Channel: "Google", Campaign: "December search", Vendor: "Google", "Cost Type": "One Time", Description: "Search campaign", Amount: "2500.00", Currency: "USD", "Payment Status": "posted", Allocations: "", "Recurrence End Date": "", Notes: "" },
  { Date: "2026-12-09", Month: "2026-12", Product: "", "Marketing Category": "Agency & Consulting", Channel: "Other", Campaign: "Brand retainer", Vendor: "Example Agency", "Cost Type": "Recurring", Description: "Shared retainer", Amount: "5000.00", Currency: "USD", "Payment Status": "posted", Allocations: "BayEngage 50%; BayRewards 30%; InboxEagle 20%", "Recurrence End Date": "", Notes: "" },
];
