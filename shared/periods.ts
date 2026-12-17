export function currentPeriod(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftPeriod(period: string, delta: number): string {
  const [yearText, monthText] = period.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Invalid financial period: ${period}`);
  }
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function periodsEnding(end: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => shiftPeriod(end, index - (count - 1)));
}

export function periodsBetween(start: string, end: string): string[] {
  const periods: string[] = [];
  let cursor = start;
  for (let guard = 0; guard < 36; guard += 1) {
    periods.push(cursor);
    if (cursor === end) return periods;
    cursor = shiftPeriod(cursor, 1);
  }
  throw new Error("Date range cannot exceed 36 months.");
}

export function financialYearPeriods(
  startMonth: number,
  anchorPeriod: string,
  which: "current" | "previous",
): string[] {
  if (startMonth < 1 || startMonth > 12) throw new Error("Financial year start month must be 1–12.");
  const [yearText, monthText] = anchorPeriod.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  let startYear = month >= startMonth ? year : year - 1;
  if (which === "previous") startYear -= 1;
  const start = `${startYear}-${String(startMonth).padStart(2, "0")}`;
  return Array.from({ length: 12 }, (_, index) => shiftPeriod(start, index));
}

export function previousPeriod(period: string): string {
  return shiftPeriod(period, -1);
}

export function periodLabel(period: string): string {
  const [yearText, monthText] = period.split("-");
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, 1));
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}
