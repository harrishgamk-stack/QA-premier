import type ExcelJS from "exceljs";
import {
  rmColumns,
  rmDate,
  rmNewDraft,
  rmParseQuantity,
  rmRecordCells,
  type RmBootstrap,
  type RmDraft,
  type RmRecord,
  type RmSupplier,
  type RmMaterial,
} from "./rm-domain";
export const rmExcelColumns = [
  1, 2, 4, 9, 11, 13, 14, 16, 20, 21, 24, 25, 26, 27,
];
function fitRowText(
  sheet: ExcelJS.Worksheet,
  row: number,
  column: number,
  endColumn: number,
  text: string,
) {
  const cell = sheet.getCell(row, column),
    size = cell.font?.size || 11;
  const width =
    Array.from(
      { length: endColumn - column + 1 },
      (_, i) => ((sheet.getColumn(column + i).width || 9) * 7 + 5) * 0.75,
    ).reduce((a, b) => a + b, 0) - 8;
  const measured = text.split("\n").reduce((total, line) => {
    const points = [...line].reduce(
      (sum, char) =>
        sum +
        size *
          (/[il.,' ]/.test(char) ? 0.28 : /[MW@#]/.test(char) ? 0.9 : 0.56),
      0,
    );
    return (
      total + Math.max(1, Math.ceil(points / width)) + (points > width ? 1 : 0)
    );
  }, 0);
  cell.alignment = { ...cell.alignment, wrapText: true, vertical: "middle" };
  sheet.getRow(row).height = Math.min(
    409.5,
    Math.max(
      sheet.getRow(row).height || sheet.properties.defaultRowHeight || 15,
      measured * size * 1.25 + 6,
    ),
  );
}
type Value = string | number | boolean | Date | null;
function value(cell: ExcelJS.CellValue): Value {
  if (cell == null) return null;
  if (
    cell instanceof Date ||
    typeof cell === "string" ||
    typeof cell === "number" ||
    typeof cell === "boolean"
  )
    return cell;
  if ("result" in cell) return value(cell.result as ExcelJS.CellValue);
  if ("richText" in cell)
    return cell.richText.map((part) => part.text).join("");
  if ("text" in cell) return cell.text;
  throw new Error("An Excel cell contains an error or unsupported value.");
}
const text = (cell: Value) =>
  cell == null
    ? ""
    : cell instanceof Date
      ? cell.toISOString().slice(0, 10)
      : String(cell).trim();
function analysisText(cell: Value, format: string) {
  if (typeof cell !== "number") return text(cell);
  if (!Number.isSafeInteger(cell) || cell < 0)
    throw new Error(
      "Keep historical analysis numbers as exact text identifiers.",
    );
  if (!format || ["General", "@"].includes(format)) return String(cell);
  const match = format.match(/^(?:"([^"]*)")?(0+)(?:"([^"]*)")?$/);
  if (!match)
    throw new Error(
      "This analysis number uses a custom Excel display format. Convert that identifier to exact text before importing.",
    );
  return (
    (match[1] || "") +
    String(cell).padStart(match[2].length, "0") +
    (match[3] || "")
  );
}
function date(cell: Value, optional = false) {
  if (optional && (cell === null || cell === "")) return "";
  if (cell instanceof Date)
    return rmDate(cell.toISOString().slice(0, 10), "Excel date");
  if (typeof cell === "number")
    return rmDate(
      new Date(Date.UTC(1899, 11, 30) + Math.floor(cell) * 86400000)
        .toISOString()
        .slice(0, 10),
      "Excel date",
    );
  const raw = text(cell),
    parts = raw.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  return rmDate(
    parts
      ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`
      : raw,
    "Excel date",
    optional,
  );
}
export interface RmImportRow {
  sheet: string;
  row: number;
  analysisNo: string;
  draft: RmDraft | null;
  historical: {
    analysisNo: string;
    coa: string;
    sign: string;
    row: number;
    expiry?: string;
  };
  warnings?: string[];
  errors: string[];
}
export async function parseRmRegister(
  bytes: ArrayBuffer,
  master: RmBootstrap,
): Promise<{ rows: RmImportRow[]; ignored: number }> {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default,
    book = new Excel.Workbook();
  await book.xlsx.load(bytes);
  const rows: RmImportRow[] = [];
  let ignored = 0,
    found = false;
  const seen = new Set<string>();
  for (const sheet of book.worksheets) {
    let header = 0;
    for (let n = 1; n <= Math.min(20, sheet.rowCount); n++) {
      const labels = rmExcelColumns.map((col) =>
        text(value(sheet.getCell(n, col).value)).toUpperCase(),
      );
      if (
        labels[0] === "DATE" &&
        labels[1] === "ANALYSIS NO." &&
        labels[2] === "RAW MATERIAL"
      ) {
        header = n;
        break;
      }
    }
    if (!header) continue;
    found = true;
    let groupedDate = "";
    for (let n = header + 1; n <= sheet.rowCount; n++) {
      const cells = rmExcelColumns.map((col) =>
        value(sheet.getCell(n, col).value),
      );
      // COA OK / STA / PLANT / SIGN defaults alone are not deliveries.
      if ([0, 1, 2, 3, 4, 6, 7].every((i) => !text(cells[i]))) {
        groupedDate = "";
        ignored++;
        continue;
      }
      if (
        cells.some((cell) =>
          /^(Prepare By|Received By|Date):$/i.test(text(cell)),
        )
      ) {
        groupedDate = "";
        continue;
      }
      if (text(cells[0])) {
        try {
          groupedDate = date(cells[0]);
        } catch {
          groupedDate = "";
        }
      }
      let analysisNo = text(cells[1]);
      const errors: string[] = [];
      const warnings: string[] = [];
      let expiry = "",
        sourceExpiry = "";
      let draft: RmDraft | null = null;
      try {
        analysisNo = analysisText(cells[1], sheet.getCell(n, 2).numFmt);
        if (!analysisNo)
          throw new Error("Historical analysis number is required.");
        if (seen.has(analysisNo))
          throw new Error("Duplicate analysis number in this workbook.");
        seen.add(analysisNo);
        const matching = master.materials.filter(
          (item) =>
            item.name.trim().replace(/\s+/g, " ").toUpperCase() ===
            text(cells[2]).replace(/\s+/g, " ").toUpperCase(),
        );
        if (matching.length !== 1)
          throw new Error(
            "Map this material name to one Material Master entry first.",
          );
        const material = matching[0];
        const suppliers = master.suppliers.filter(
          (item) =>
            item.name.trim().replace(/\s+/g, " ").toUpperCase() ===
              text(cells[7]).replace(/\s+/g, " ").toUpperCase() &&
            material.suppliers.includes(item.id),
        );
        if (suppliers.length !== 1)
          throw new Error(
            "Map this supplier to the material's approved suppliers first.",
          );
        const pack = rmParseQuantity(text(cells[4]));
        const quantity = text(cells[4])
          ? (pack?.quantity ?? Number(cells[4]))
          : null;
        if (
          quantity !== null &&
          ((typeof cells[4] !== "number" && typeof cells[4] !== "string") ||
            !Number.isFinite(quantity) ||
            quantity <= 0)
        )
          throw new Error("Quantity must be positive numeric data.");
        const plant = text(cells[11]).toUpperCase();
        if (plant !== "GMP" && plant !== "LD" && plant !== "A" && plant !== "C")
          throw new Error(
            "Plant must be A, C, GMP or LD and mapped by an administrator.",
          );
        const kilograms = text(cells[5])
          ? Number(
              text(cells[5])
                .replace(/,/g, "")
                .replace(/\s*KG$/i, ""),
            )
          : null;
        if (
          kilograms !== null &&
          (!Number.isFinite(kilograms) || kilograms <= 0)
        )
          throw new Error("QTY/KG must be positive when provided.");
        if (!text(cells[6])) throw new Error("Lot Number is required.");
        try {
          expiry = date(cells[13], true);
        } catch {
          sourceExpiry = text(cells[13]);
          warnings.push(`Invalid source EXP preserved: ${sourceExpiry}`);
        }
        if (quantity === null)
          warnings.push(
            "Source quantity is blank; correct before starting an inspection.",
          );
        if (!text(cells[3]))
          warnings.push(
            "Source D/O number is blank; correct before starting an inspection.",
          );
        if (
          pack &&
          (kilograms === null || Math.abs(pack.kg - kilograms) > 0.001)
        )
          warnings.push(
            `Pack quantity calculates ${pack.kg} kg; recorded QTY/KG is ${kilograms ?? "blank"}. Recorded value preserved.`,
          );
        draft = {
          ...rmNewDraft(material, suppliers[0].id),
          date: groupedDate || date(cells[0]),
          plant,
          deliveryOrder: text(cells[3]),
          quantity,
          quantityText: pack ? text(cells[4]) : "",
          qtyKg: kilograms,
          lotNumber: text(cells[6]),
          remarks: text(cells[9]),
          sta: text(cells[10]),
          expiry,
          coa: "Pending verification",
          coaPresent: false,
          coaReason: "",
          duplicateReason: "Historical workbook entry reviewed during import",
        };
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "Invalid row.");
      }
      rows.push({
        sheet: sheet.name,
        row: n,
        analysisNo,
        draft,
        historical: {
          analysisNo,
          coa: text(cells[8]),
          sign: text(cells[12]),
          row: n,
          ...(sourceExpiry ? { expiry: sourceExpiry } : {}),
        },
        warnings,
        errors,
      });
    }
  }
  if (!found)
    throw new Error("The supplied incoming register headers were not found.");
  return { rows, ignored };
}
export async function createRmWorkbook(
  records: RmRecord[],
  templateBytes: ArrayBuffer,
  footer: { preparedBy: string; receivedBy: string; date: string },
) {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default,
    templateBook = new Excel.Workbook(),
    book = new Excel.Workbook();
  await templateBook.xlsx.load(templateBytes);
  const original = templateBook.worksheets[0];
  book.creator = "Premier Centre Group";
  book.title = "RAW MATERIAL INCOMING";
  const pages = Math.max(1, Math.ceil(records.length / 225));
  for (let page = 0; page < pages; page++) {
    const sheet = book.addWorksheet(
      page ? `Register ${page + 1}` : original.name,
    );
    sheet.properties = structuredClone(original.properties);
    sheet.pageSetup = structuredClone(original.pageSetup);
    sheet.views = structuredClone(original.views);
    for (let col = 1; col <= 29; col++) {
      sheet.getColumn(col).width = original.getColumn(col).width;
      sheet.getColumn(col).hidden = original.getColumn(col).hidden;
    }
    for (let n = 1; n <= 232; n++) {
      sheet.getRow(n).height = original.getRow(n).height;
      for (let col = 1; col <= 29; col++) {
        const src = original.getCell(n, col),
          dest = sheet.getCell(n, col);
        dest.style = structuredClone(src.style);
        if (!src.isMerged || src.master.address === src.address)
          dest.value = src.value;
      }
    }
    for (const merge of original.model.merges) sheet.mergeCells(merge);
    records.slice(page * 225, (page + 1) * 225).forEach((record, index) =>
      rmRecordCells(record).forEach((v, column) => {
        const cell = sheet.getCell(index + 5, rmExcelColumns[column]);
        cell.value =
          [0, 13].includes(column) &&
          typeof v === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(v)
            ? new Date(`${v}T00:00:00Z`)
            : v;
        if ([0, 13].includes(column)) cell.numFmt = "dd/mm/yyyy";
        if ([4, 5].includes(column)) cell.numFmt = "0.###";
        fitRowText(
          sheet,
          index + 5,
          rmExcelColumns[column],
          column < 13 ? rmExcelColumns[column + 1] - 1 : 28,
          String(v ?? ""),
        );
      }),
    );
    sheet.getCell("E232").value = footer.preparedBy;
    sheet.getCell("Q232").value = footer.receivedBy;
    sheet.getCell("AA232").value = footer.date
      ? new Date(`${rmDate(footer.date, "Footer date")}T00:00:00Z`)
      : null;
    sheet.getCell("AA232").numFmt = "dd/mm/yyyy";
    fitRowText(sheet, 232, 5, 7, footer.preparedBy);
    fitRowText(sheet, 232, 16, 16, "Received By:");
    fitRowText(sheet, 232, 17, 19, footer.receivedBy);
    fitRowText(sheet, 232, 27, 28, footer.date);
  }
  // Preserve the original blank ancillary sheets, without mistaking them for register pages.
  for (const source of templateBook.worksheets.slice(1))
    if (!book.getWorksheet(source.name)) book.addWorksheet(source.name);
  return book;
}
export type RmMasterImport = {
  kind: "supplier" | "material";
  data: RmSupplier | RmMaterial;
};
export async function parseRmMasterWorkbook(
  bytes: ArrayBuffer,
  master: RmBootstrap,
): Promise<{ rows: RmMasterImport[]; errors: string[] }> {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default,
    book = new Excel.Workbook();
  await book.xlsx.load(bytes);
  const rows: RmMasterImport[] = [],
    errors: string[] = [];
  for (const sheet of book.worksheets) {
    const headers = new Map<string, number>();
    sheet
      .getRow(1)
      .eachCell((cell, col) =>
        headers.set(cell.text.trim().toLowerCase(), col),
      );
    const supplierSheet =
        headers.has("supplier code") && headers.has("supplier name"),
      materialSheet =
        headers.has("material code") && headers.has("material name");
    if (!supplierSheet && !materialSheet) continue;
    sheet.eachRow((row, n) => {
      if (n === 1) return;
      const get = (label: string) =>
        headers.has(label) ? row.getCell(headers.get(label)!).text.trim() : "";
      if (!get(supplierSheet ? "supplier code" : "material code")) return;
      try {
        if (supplierSheet) {
          const code = get("supplier code"),
            old = master.suppliers.find((item) => item.code === code);
          if (old)
            throw new Error(
              `Supplier code ${code} exists. Edit it in Supplier Master.`,
            );
          rows.push({
            kind: "supplier",
            data: {
              id: crypto.randomUUID(),
              code,
              name: get("supplier name"),
              contact: get("contact"),
              approval: "Pending",
              active: true,
              version: 0,
            },
          });
        } else {
          const code = get("material code");
          if (master.materials.some((item) => item.code === code))
            throw new Error(
              `Material code ${code} exists. Edit it in Material Master.`,
            );
          const supplier = master.suppliers.find(
            (item) => item.code === get("default supplier code"),
          );
          if (!supplier)
            throw new Error(
              "Import suppliers first, then match Default Supplier Code.",
            );
          const alternative = get("alternative supplier codes")
            .split(/[,;]/)
            .map((v) => v.trim())
            .filter(Boolean)
            .map((code) => {
              const supplier = master.suppliers.find(
                (item) => item.code === code,
              );
              if (!supplier) throw new Error(`Unknown supplier code ${code}`);
              return supplier.id;
            });
          const plant = get("default plant").toUpperCase();
          if (plant && !["A", "C", "GMP", "LD"].includes(plant))
            throw new Error("Default Plant must be A, C, GMP or LD.");
          const factor = get("kg factor") ? Number(get("kg factor")) : null;
          if (factor !== null && (!Number.isFinite(factor) || factor <= 0))
            throw new Error("KG Factor must be positive.");
          rows.push({
            kind: "material",
            data: {
              id: crypto.randomUUID(),
              code,
              name: get("material name"),
              default_supplier_id: supplier.id,
              suppliers: [...new Set([supplier.id, ...alternative])],
              default_plant: (plant || null) as RmMaterial["default_plant"],
              uom: get("unit"),
              kg_factor: factor,
              active: true,
              version: 0,
            },
          });
        }
      } catch (error) {
        errors.push(
          `${sheet.name}, row ${n}: ${error instanceof Error ? error.message : "Invalid row"}`,
        );
      }
    });
  }
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.kind}:${row.data.code}`;
    if (seen.has(key))
      errors.push(
        `Duplicate ${row.kind} code ${row.data.code} in this workbook.`,
      );
    seen.add(key);
    if (!row.data.name.trim())
      errors.push(`${row.data.code}: name is required.`);
    if (row.kind === "material" && !("uom" in row.data && row.data.uom.trim()))
      errors.push(`${row.data.code}: Unit is required.`);
  }
  if (!rows.length && !errors.length)
    errors.push(
      "Use Supplier Code / Supplier Name or Material Code / Material Name headers in row 1.",
    );
  return { rows, errors };
}
