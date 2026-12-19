import Papa from "papaparse";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function sanitizeExportValue(value: string | number): string | number {
  if (typeof value !== "string") return value;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export function sanitizeRows(rows: Record<string, string | number>[]): Record<string, string | number>[] {
  return rows.map((row) => {
    const next: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(row)) next[key] = sanitizeExportValue(value);
    return next;
  });
}

export function majorUnits(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportCsv(filename: string, rows: Record<string, string | number>[]) {
  const csv = Papa.unparse(sanitizeRows(rows));
  download(filename, new Blob([csv], { type: "text/csv;charset=utf-8" }));
}

export async function exportExcel(filename: string, rows: Record<string, string | number>[], sheetName = "Report") {
  const { exportExcelWorkbook } = await import("./export-excel");
  await exportExcelWorkbook(filename, rows, sheetName);
}
