import type { AllocationSlice, EmployeeAllocation, EmployeeCostLine, EmploymentStatus, RecordStatus } from "./types";

/** Display fields copied onto a product share. Salary totals are intentionally absent. */
export interface EmployeeCostIdentity {
  id: string;
  employeeCode: string;
  name: string;
  designation: string;
  team: string;
  employmentStatus: EmploymentStatus;
}

export interface EmployeeCostLineInput {
  allocationId: string;
  employee: EmployeeCostIdentity;
  financialPeriod: string;
  currency: string;
  allocations: { productId: string; amountMinor: number; percentBps?: number }[];
  illustrative: boolean;
  status: RecordStatus;
}

export function employeeCostLineId(allocationId: string, productId: string): string {
  return `${allocationId}_${productId}`;
}

/** Group name shown for the aggregate Common record. Older records without a name stay labeled Common. */
export function commonEmployeeGroupName(name?: string | null): string {
  const trimmed = name?.trim() ?? "";
  return trimmed.length >= 2 ? trimmed.slice(0, 80) : "Common";
}

/** Case-insensitive A–Z order for employee and Common team names. */
export function compareEmployeeCostNames(a: string, b: string): number {
  return a.trim().localeCompare(b.trim(), undefined, { sensitivity: "base" });
}

/** Stable identity for one Common team across months. Legacy records use their document id. */
export function commonEmployeeTeamId(record: { id: string; teamId?: string | null }): string {
  const teamId = record.teamId?.trim() ?? "";
  return teamId.length > 0 ? teamId : record.id;
}

const COMMON_HEADCOUNT_DESIGNATION = /^\d+\s+employees?$/i;

export function isCommonEmployeeCostLine(line: { team?: string | null }): boolean {
  return (line.team ?? "") === "Common";
}

export function commonHeadcountDesignation(headcount: number): string {
  return `${headcount} employees`;
}

/** Product-readable Common share lines must not carry headcount in designation. */
export function commonCostLineDesignation(): string {
  return "";
}

/**
 * Common headcount is visible only to Admin and HR / Finance.
 * Product Heads and Viewers always get an empty Common designation, even if older share lines still store it.
 */
export function visibleEmployeeCostDesignation(
  line: { team: string; designation: string; employeeId: string },
  canViewCommonHeadcount: boolean,
  commonHeadcountById?: ReadonlyMap<string, number>,
): string {
  if (!isCommonEmployeeCostLine(line)) return line.designation;
  if (!canViewCommonHeadcount) return "";
  const counted = commonHeadcountById?.get(line.employeeId);
  if (typeof counted === "number" && counted > 0) return commonHeadcountDesignation(counted);
  if (COMMON_HEADCOUNT_DESIGNATION.test(line.designation.trim())) return line.designation.trim();
  return "";
}

/**
 * One document per product share. Each document carries that product's amount and
 * its own percentage only, never the employee monthly total or another product's share.
 */
export function buildEmployeeCostLines(input: EmployeeCostLineInput): EmployeeCostLine[] {
  return input.allocations.map((slice) => ({
    id: employeeCostLineId(input.allocationId, slice.productId),
    allocationId: input.allocationId,
    employeeId: input.employee.id,
    productId: slice.productId,
    employeeCode: input.employee.employeeCode,
    name: input.employee.name,
    designation: input.employee.designation,
    team: input.employee.team,
    employmentStatus: input.employee.employmentStatus,
    financialPeriod: input.financialPeriod,
    currency: input.currency,
    amountMinor: slice.amountMinor,
    percentBps: slice.percentBps ?? 0,
    illustrative: input.illustrative,
    status: input.status,
  }));
}

export function allocationSliceForProduct(allocation: EmployeeAllocation | undefined, productId: string): AllocationSlice | undefined {
  if (!allocation || !productId || productId === "all") return undefined;
  return allocation.allocations.find((slice) => slice.productId === productId);
}

export function employeeAllocatedToProduct(allocation: EmployeeAllocation | undefined, productId: string): boolean {
  return allocationSliceForProduct(allocation, productId) != null;
}

export function employeeCostLineBody(line: EmployeeCostLine): Omit<EmployeeCostLine, "id"> {
  return {
    allocationId: line.allocationId,
    employeeId: line.employeeId,
    productId: line.productId,
    employeeCode: line.employeeCode,
    name: line.name,
    designation: line.designation,
    team: line.team,
    employmentStatus: line.employmentStatus,
    financialPeriod: line.financialPeriod,
    currency: line.currency,
    amountMinor: line.amountMinor,
    percentBps: line.percentBps,
    illustrative: line.illustrative,
    status: line.status,
  };
}
