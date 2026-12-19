import { useState } from "react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { exportExcel } from "@/lib/export";

export function FinanceImportCard({
  title,
  instructions,
  templateName,
  templateRows,
  previewColumns,
  previewRows,
  errors,
  pending,
  onRows,
  onImport,
}: {
  title: string;
  instructions: string;
  templateName: string;
  templateRows: Record<string, string>[];
  previewColumns: string[];
  previewRows: string[][];
  errors: string[];
  pending: boolean;
  onRows: (rows: Record<string, unknown>[]) => void;
  onImport: () => void;
}) {
  const [fileName, setFileName] = useState("");

  async function readFile(file: File) {
    const buffer = await file.arrayBuffer();
    const parsed = file.name.toLowerCase().endsWith(".csv")
      ? Papa.parse<Record<string, string>>(new TextDecoder().decode(buffer), { header: true, skipEmptyLines: true }).data
      : (() => {
          const book = XLSX.read(buffer, { type: "array", cellDates: true });
          return XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[book.SheetNames[0]], { raw: false, defval: "" });
        })();
    setFileName(file.name);
    onRows(parsed.filter((row) => Object.values(row).some((value) => String(value ?? "").trim())));
  }

  return (
    <div className="rounded-2xl border border-[#E6E8EF] bg-white p-4 text-sm">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-[#667085]">{instructions}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" onClick={() => exportExcel(templateName, templateRows, "Template")}>Download template</Button>
        <label className="inline-flex cursor-pointer items-center rounded-lg border border-[#E6E8EF] bg-white px-3 py-2 text-sm">
          Choose file
          <input className="sr-only" type="file" accept=".csv,.xlsx,.xls" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readFile(file); }} />
        </label>
      </div>
      {fileName ? <p className="mt-2 text-xs text-[#667085]">Previewing {fileName}</p> : null}
      {errors.length > 0 ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-rose-700">
          {errors.slice(0, 8).map((error) => <li key={error}>{error}</li>)}
        </ul>
      ) : null}
      {previewRows.length > 0 ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{previewColumns.map((label) => <th key={label} className="px-2 py-2 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody>
              {previewRows.slice(0, 8).map((row, index) => (
                <tr key={`${row.join("|")}-${index}`} className="border-b border-[#F2F4F7]">
                  {row.map((cell, cellIndex) => <td key={`${cellIndex}-${cell}`} className="px-2 py-2">{cell || "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {previewRows.length > 8 ? <p className="mt-2 text-xs text-[#667085]">Showing 8 of {previewRows.length} valid rows.</p> : null}
        </div>
      ) : null}
      {previewRows.length > 0 || errors.length > 0 ? (
        <Button className="mt-3" disabled={pending || previewRows.length === 0 || errors.length > 0} onClick={onImport}>
          {pending ? "Importing…" : `Import ${previewRows.length} rows`}
        </Button>
      ) : null}
    </div>
  );
}
