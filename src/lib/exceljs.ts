type ExcelJSModule = typeof import("exceljs");

function asExcelJS(value: unknown): ExcelJSModule | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { Workbook?: unknown; default?: unknown };
  if (typeof record.Workbook === "function") return value as ExcelJSModule;
  if (record.default && typeof record.default === "object" && typeof (record.default as { Workbook?: unknown }).Workbook === "function") {
    return record.default as ExcelJSModule;
  }
  return null;
}

/** exceljs.min.js is a UMD bundle. In the browser it can attach to window.ExcelJS instead of the ESM namespace. */
export async function loadExcelJS(): Promise<ExcelJSModule> {
  const loaded = await import("exceljs");
  const fromModule = asExcelJS(loaded) ?? asExcelJS(loaded.default);
  if (fromModule) return fromModule;
  const fromWindow = asExcelJS((globalThis as { ExcelJS?: unknown }).ExcelJS);
  if (fromWindow) return fromWindow;
  throw new Error("Excel support failed to load.");
}
