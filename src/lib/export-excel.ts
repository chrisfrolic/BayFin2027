import { download, sanitizeRows } from "./export";

async function loadExcelJS() {
  const module = await import("exceljs");
  return module.default ?? module;
}

export async function exportExcelWorkbook(filename: string, rows: Record<string, string | number>[], sheetName = "Report") {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || "Report");
  const sanitized = sanitizeRows(rows);
  const headers = sanitized[0] ? Object.keys(sanitized[0]) : [];
  sheet.addRow(headers);
  for (const row of sanitized) sheet.addRow(headers.map((header) => row[header] ?? ""));
  const output = await workbook.xlsx.writeBuffer();
  download(filename, new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}
