import type ExcelJS from "exceljs";
import layouts from "./fg-layout.json";
import { fgMonthNames, type FgCell, type FgMonth, type FgRow } from "./fg-model";
import { fgMonthsBetween } from "./fg-domain";

export interface FgImportedMonth {
  month: string;
  templateKey: string;
  rows: { sequence: number; source_row: number; cells: FgCell[] }[];
}
function sourceValue(value: ExcelJS.CellValue): FgCell {
  if (value == null) return "";
  if (value instanceof Date) return { date: value.toISOString() };
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  if ("formula" in value || "sharedFormula" in value) return sourceValue(value.result as ExcelJS.CellValue);
  if ("text" in value) return value.text;
  throw new Error("An Excel cell contains an unsupported error value. Correct that cell before importing.");
}
export async function parseFgWorkbook(bytes: ArrayBuffer, filename: string, suppliedYear?: number): Promise<FgImportedMonth[]> {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default;
  const source = new Excel.Workbook();
  await source.xlsx.load(bytes);
  const yearMatch = filename.match(/\b(20\d{2}|21\d{2})\b/);
  const year = suppliedYear || (yearMatch ? Number(yearMatch[1]) : undefined);
  if (!year || year < 2000 || year > 2199) throw new Error("Enter the workbook year before importing.");
  const result: FgImportedMonth[] = [];
  for (const sheet of source.worksheets) {
    const monthIndex = fgMonthNames.indexOf(sheet.name.trim().slice(0, 3).toUpperCase());
    if (monthIndex < 0) continue;
    const sheetYear = sheet.name.match(/(20\d{2}|21\d{2})/)?.[1];
    let headerRow = 0;
    for (let row = 1; row <= 15; row++) if (String(sourceValue(sheet.getCell(row, 2).value)).replace(/\s/g, "").toLowerCase() === "batchno") { headerRow = row; break; }
    if (!headerRow || String(sourceValue(sheet.getCell(headerRow, 6).value)).trim().toLowerCase() !== "product") throw new Error(`${sheet.name}: the original Batch No / Product headers were not found.`);
    for (const [column, expected] of [[16, "releasestatus"], [17, "approvedby"], [18, "warehouse"], [20, "warehouse"]] as const) {
      if (!String(sourceValue(sheet.getCell(headerRow, column).value)).replace(/\s/g, "").toLowerCase().includes(expected)) throw new Error(`${sheet.name}: the original approval or warehouse columns have moved.`);
    }
    const rows: FgImportedMonth["rows"] = [];
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber <= headerRow + 1) return;
      const cells = Array.from({ length: 19 }, (_, column) => sourceValue(row.getCell(column + 2).value));
      if (cells[0] === "" && cells[4] === "") return;
      rows.push({ sequence: rows.length + 1, source_row: rowNumber, cells });
    });
    if (rows.length) result.push({ month: `${sheetYear || year}-${String(monthIndex + 1).padStart(2, "0")}`, templateKey: Number(sheetYear || year) === 2026 ? fgMonthNames[monthIndex] : "DEC", rows });
  }
  result.sort((a, b) => a.month.localeCompare(b.month));
  if (!result.length) throw new Error("No monthly tracking rows were found.");
  if (new Set(result.map((month) => month.month)).size !== result.length) throw new Error("The workbook contains more than one sheet for the same month.");
  return result;
}
export async function createFgWorkbook(rows: FgRow[], from: string, to: string, months: FgMonth[], templateBytes: ArrayBuffer) {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default;
  const templates = new Excel.Workbook(), workbook = new Excel.Workbook();
  await templates.xlsx.load(templateBytes);
  workbook.creator = "Premier Centre Group";
  workbook.title = "FINISHED GOOD APPROVAL TRACKING LIST";
  const range = fgMonthsBetween(from, to), years = new Set(range.map((month) => month.slice(0, 4)));
  for (const month of range) {
    const meta = months.find((item) => item.month === month);
    const key = meta?.template_key || "DEC";
    const layout = layouts[key as keyof typeof layouts] || layouts.DEC;
    const template = templates.getWorksheet(key) || templates.getWorksheet("DEC")!;
    const tabName = fgMonthNames[Number(month.slice(5)) - 1] + (years.size > 1 ? ` ${month.slice(0, 4)}` : "");
    const sheet = workbook.addWorksheet(tabName);
    sheet.properties = structuredClone(template.properties);
    for (let column = 1; column <= 20; column++) {
      const sourceColumn = template.getColumn(column);
      sheet.getColumn(column).width = sourceColumn.width || layout.columns[column - 1]?.width || 13;
      sheet.getColumn(column).hidden = sourceColumn.hidden || false;
    }
    for (let row = 1; row <= layout.headerEnd; row++) {
      sheet.getRow(row).height = template.getRow(row).height;
      for (let column = 1; column <= 20; column++) {
        const sourceCell = template.getCell(row, column), target = sheet.getCell(row, column);
        if (!sourceCell.isMerged || sourceCell.master.address === sourceCell.address) target.value = sourceCell.value;
        target.style = structuredClone(sourceCell.style);
      }
    }
    for (const merge of template.model.merges) sheet.mergeCells(merge);
    sheet.views = [{ state: "frozen", xSplit: 2, ySplit: layout.headerEnd, topLeftCell: `C${layout.headerEnd + 1}` }];
    sheet.pageSetup = { fitToPage: true, margins: layout.pageSetup.margins, paperSize: layout.pageSetup.paperSize, orientation: "landscape", fitToWidth: 1, fitToHeight: 0, printTitlesRow: `1:${layout.headerEnd}` };
    const selected = rows.filter((row) => row.month === month).sort((a, b) => a.sequence - b.sequence);
    selected.forEach((record, index) => {
      const rowNumber = layout.headerEnd + 1 + index;
      record.cells.forEach((value, column) => {
        const cell = sheet.getCell(rowNumber, column + 2);
        cell.style = structuredClone(layout.bodyStyles[column + 1]) as unknown as ExcelJS.Style;
        cell.value = value && typeof value === "object" ? new Date(value.date) : value;
        if (value && typeof value === "object" && !(cell.numFmt || "").includes("d")) cell.numFmt = "dd/mm/yyyy hh:mm";
      });
    });
    sheet.autoFilter = `B${layout.headerEnd}:T${Math.max(layout.headerEnd + 1, layout.headerEnd + selected.length)}`;
    sheet.pageSetup.printArea = `B2:T${Math.max(layout.headerEnd + 1, layout.headerEnd + selected.length)}`;
  }
  return workbook;
}
