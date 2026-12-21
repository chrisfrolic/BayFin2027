import { occurrenceDate } from "./recurring-expenses";

export function carriedRecordId(sourceId: string, period: string): string {
  return `${sourceId}_${period}`;
}

export function carriedTransactionDate(transactionDate: string, period: string): string {
  const day = Number(transactionDate.slice(8, 10));
  return occurrenceDate(period, Number.isInteger(day) && day > 0 ? day : 1);
}

export interface CarryCandidate {
  id: string;
  status: string;
  name: string;
  infraCategory: string;
  vendor: string;
}

function fingerprint(record: Pick<CarryCandidate, "name" | "infraCategory" | "vendor">): string {
  return `${record.name.trim().toLowerCase()}|${record.infraCategory}|${record.vendor.trim().toLowerCase()}`;
}

/** Posted source bills that are not already present in the target month. Existing target rows are left unchanged. */
export function infrastructureToCarry(previous: CarryCandidate[], existing: CarryCandidate[], period: string): CarryCandidate[] {
  const existingIds = new Set(existing.map((item) => item.id));
  const posted = new Set(existing.filter((item) => item.status === "posted").map(fingerprint));
  return previous.filter((item) => {
    if (item.status !== "posted") return false;
    if (existingIds.has(carriedRecordId(item.id, period))) return false;
    if (posted.has(fingerprint(item))) return false;
    return true;
  });
}
