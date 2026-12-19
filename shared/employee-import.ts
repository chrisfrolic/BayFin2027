import { parseMoneyToMinor } from "./money";
import { prepareAllocation } from "./finance";
import { CURRENCIES, type AllocationSlice, type EmploymentStatus, type Product } from "./types";

export interface EmployeeImportRow {
  rowNumber: number;
  employeeCode: string;
  name: string;
  designation: string;
  team: string;
  employmentStatus: EmploymentStatus;
  joiningDate: string;
  monthlyCostMinor: number;
  currency: string;
  allocations: AllocationSlice[];
}

export interface ExistingEmployeeRef {
  id: string;
  employeeCode: string;
  name: string;
  team: string;
}

function headerKey(key: string): string {
  return key.replace(/^\uFEFF/, "").replace(/\u00a0/g, " ").trim().toLowerCase();
}

export function normalizeImportRecord(row: Record<string, unknown>): Record<string, string> {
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

function excelSerialToIso(value: string): string | null {
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const serial = Number(value);
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000;
  return new Date(utc).toISOString().slice(0, 10);
}

export function normalizeJoiningDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const serial = excelSerialToIso(trimmed);
  if (serial) return serial;
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, "0");
    const month = dmy[2].padStart(2, "0");
    return `${dmy[3]}-${month}-${day}`;
  }
  throw new Error("Joining date must be blank or a valid date.");
}

function parseAllocations(value: string, monthlyCostMinor: number, products: Product[]): AllocationSlice[] {
  if (!value.trim()) return [];
  const parts = value.split(/[;|]/).map((part) => part.trim()).filter(Boolean);
  const rows = parts.map((part) => {
    const match = part.match(/^(.+?)[\s:]+(\d+(?:\.\d{1,2})?)\s*%?$/);
    if (!match) throw new Error(`Could not read allocation "${part}". Use Product 50%.`);
    const product = products.find((item) => item.name.toLowerCase() === match[1].trim().toLowerCase() || item.id === match[1].trim());
    if (!product) throw new Error(`Unknown allocation product "${match[1].trim()}".`);
    return { productId: product.id, percentBps: Math.round(Number(match[2]) * 100) };
  });
  return prepareAllocation({ amountMinor: monthlyCostMinor, method: "percentage", rows });
}

export function parseEmployeeImportRows(
  rows: Record<string, unknown>[],
  products: Product[],
  defaultCurrency: string,
): { employees: EmployeeImportRow[]; errors: string[] } {
  const employees: EmployeeImportRow[] = [];
  const errors: string[] = [];
  const seenCodes = new Set<string>();
  const seenPeople = new Set<string>();

  rows.forEach((raw, index) => {
    const rowNumber = index + 2;
    try {
      const row = normalizeImportRecord(raw);
      const name = row.name ?? "";
      const team = row.team || row.product || "";
      const employeeCode = (row.employeecode ?? "").toUpperCase();
      const designation = row.designation ?? "";
      const statusText = (row.employmentstatus || "active").toLowerCase();
      const currency = (row.currency || defaultCurrency).toUpperCase();
      if (name.length < 2 || name.length > 80) throw new Error("Enter a name.");
      if (team.length < 2 || team.length > 80) throw new Error("Select a product.");
      if (employeeCode.length > 20) throw new Error("Employee ID must be 20 characters or fewer.");
      if (designation.length > 80) throw new Error("Designation must be 80 characters or fewer.");
      if (statusText !== "active" && statusText !== "inactive") throw new Error("Status must be active or inactive.");
      if (!CURRENCIES.includes(currency as (typeof CURRENCIES)[number])) throw new Error("Currency must be a supported 3-letter code.");
      const monthlyCostMinor = parseMoneyToMinor(row.monthlycost ?? "");
      if (monthlyCostMinor < 0) throw new Error("Employee cost cannot be negative.");
      const joiningDate = normalizeJoiningDate(row.joiningdate ?? "");
      const allocations = parseAllocations(row.allocations ?? "", monthlyCostMinor, products);
      const codeKey = employeeCode.toLowerCase();
      const personKey = `${name.toLowerCase()}|${team.toLowerCase()}`;
      if (employeeCode && seenCodes.has(codeKey)) throw new Error("This employee ID is repeated in the file.");
      if (!employeeCode && seenPeople.has(personKey)) throw new Error("This employee name and product are repeated in the file.");
      if (employeeCode) seenCodes.add(codeKey);
      seenPeople.add(personKey);
      employees.push({
        rowNumber,
        employeeCode,
        name,
        designation,
        team,
        employmentStatus: statusText,
        joiningDate,
        monthlyCostMinor,
        currency,
        allocations,
      });
    } catch (error) {
      errors.push(`Row ${rowNumber}: ${error instanceof Error ? error.message : "Invalid employee row."}`);
    }
  });

  return { employees, errors };
}

export function findExistingImportMatch(row: EmployeeImportRow, existing: ExistingEmployeeRef[]): ExistingEmployeeRef | undefined {
  if (row.employeeCode) {
    return existing.find((employee) => employee.employeeCode.toLowerCase() === row.employeeCode.toLowerCase());
  }
  return existing.find((employee) => !employee.employeeCode && employee.name.toLowerCase() === row.name.toLowerCase() && employee.team.toLowerCase() === row.team.toLowerCase());
}
