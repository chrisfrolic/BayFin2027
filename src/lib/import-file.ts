import Papa from "papaparse";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;

export function assertImportFile(file: File): void {
  const name = file.name.toLowerCase();
  if (!name.endsWith(".csv") && !name.endsWith(".xlsx")) {
    throw new Error("Upload a CSV or XLSX file.");
  }
  if (file.size <= 0 || file.size > MAX_IMPORT_BYTES) {
    throw new Error("Import files must be 2 MB or smaller.");
  }
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const record = value as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    if (typeof record.text === "string") return record.text;
    if ("result" in record) return String(record.result ?? "");
    if (Array.isArray(record.richText)) return record.richText.map((part) => part.text).join("");
  }
  return String(value);
}

async function loadExcelJS() {
  const module = await import("exceljs");
  return module.default ?? module;
}

export async function readImportRows(file: File): Promise<Record<string, unknown>[]> {
  assertImportFile(file);
  const buffer = await file.arrayBuffer();
  if (file.name.toLowerCase().endsWith(".xlsx")) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error("XLSX files must be a valid workbook.");
    }
  }
  if (file.name.toLowerCase().endsWith(".csv")) {
    const parsed = Papa.parse<Record<string, string>>(new TextDecoder().decode(buffer), { header: true, skipEmptyLines: true }).data;
    if (parsed.length > MAX_IMPORT_ROWS) throw new Error("Import files can contain at most 2,000 rows.");
    return parsed;
  }
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const headers: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell: { value: unknown }, column: number) => {
    headers[column] = cellText(cell.value).trim();
  });
  const rows: Record<string, unknown>[] = [];
  sheet.eachRow((row: { getCell: (column: number) => { value: unknown } }, rowNumber: number) => {
    if (rowNumber === 1) return;
    const record: Record<string, unknown> = {};
    headers.forEach((header, column) => {
      if (!header) return;
      record[header] = cellText(row.getCell(column).value);
    });
    rows.push(record);
  });
  if (rows.length > MAX_IMPORT_ROWS) throw new Error("Import files can contain at most 2,000 rows.");
  return rows;
}
