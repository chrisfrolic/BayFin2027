import Papa from "papaparse";
import * as XLSX from "xlsx";

export function majorUnits(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportCsv(filename: string, rows: Record<string, string | number>[]) {
  const csv = Papa.unparse(rows);
  download(filename, new Blob([csv], { type: "text/csv;charset=utf-8" }));
}

export function exportExcel(filename: string, rows: Record<string, string | number>[], sheetName = "Report") {
  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName.slice(0, 31));
  const output = XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  download(filename, new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}
