import type { CellValue } from "exceljs";
import { parseCsv } from "@/lib/vanImport";

/**
 * A spreadsheet somebody picked, as plain text cells, tab by tab. Read in the
 * browser: the file has far more in it than the import uses, and none of the
 * rest needs to leave the computer.
 */

export type SheetTab = { name: string; table: string[][] };

export const SHEET_ACCEPT = ".csv,.xlsx,.xlsm";
const MAX_BYTES = 25 * 1024 * 1024;

/** A cell as it reads on the sheet: a formula by its answer, a link by its words. */
function cellText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  if ("error" in value) return "";
  if ("hyperlink" in value) return cellText(value.text as CellValue);
  if ("result" in value) return cellText(value.result as CellValue);
  return "";
}

export async function readSpreadsheet(file: File): Promise<SheetTab[]> {
  if (file.size > MAX_BYTES) throw new Error("That file is over 25 MB. Save just the vans tab as a CSV and pick that.");
  const bytes = await file.arrayBuffer();

  if (/\.csv$/i.test(file.name)) {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // Excel's plain "CSV", without the UTF-8.
      text = new TextDecoder("windows-1252").decode(bytes);
    }
    return [{ name: file.name, table: parseCsv(text) }];
  }
  if (!/\.xls[xm]$/i.test(file.name)) {
    throw new Error("Pick the Excel file (.xlsx) or a CSV of the vans tab.");
  }

  // Loaded only now: the workbook library is far too big for every phone to carry.
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new Error("That Excel file could not be read. Save the vans tab as a CSV and pick that.");
  }
  return workbook.worksheets.map((sheet) => {
    const table: string[][] = [];
    sheet.eachRow((row) => {
      const cells: string[] = [];
      row.eachCell((cell, at) => {
        cells[at - 1] = cellText(cell.value);
      });
      table.push(Array.from(cells, (cell) => cell ?? ""));
    });
    return { name: sheet.name, table };
  });
}
