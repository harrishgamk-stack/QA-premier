import type { Actor, Lot, State } from "./model";
import { duplicateKey, makeLot } from "./engine";
export const importFields = [
  "grn",
  "line",
  "po",
  "deliveryOrder",
  "code",
  "name",
  "category",
  "packagingType",
  "supplier",
  "batch",
  "quantity",
  "uom",
  "manufactured",
  "expires",
  "received",
  "plant",
  "coa",
  "sds",
] as const;
export const fieldLabels: Record<string, string> = {
  grn: "GRN number",
  line: "Material line",
  po: "Purchase order",
  deliveryOrder: "Delivery order",
  code: "Material code",
  name: "Material name",
  category: "RM / PM",
  packagingType: "Packaging type",
  supplier: "Supplier",
  batch: "Supplier batch",
  quantity: "Quantity",
  uom: "Unit",
  manufactured: "Manufacturing date",
  expires: "Expiry / retest date",
  received: "Received date",
  plant: "Plant",
  coa: "COA available",
  sds: "SDS required",
};
export function parseCsv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && raw[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
export async function readImport(file: File) {
  if (file.size > 10 * 1024 * 1024)
    throw new Error("Import files must be 10 MB or smaller.");
  if (file.name.toLowerCase().endsWith(".csv")) {
    const rows = parseCsv(await file.text());
    if (rows.length > 2001) throw new Error("Maximum 2,000 rows per import.");
    return rows;
  }
  if (!file.name.toLowerCase().endsWith(".xlsx"))
    throw new Error("Choose an .xlsx or .csv file.");
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const wb = new ExcelJS.Workbook();
  const bytes = await file.arrayBuffer();
  validateXlsxArchive(bytes);
  await wb.xlsx.load(bytes);
  const sheet = wb.worksheets[0];
  if (!sheet) throw new Error("Workbook has no worksheet.");
  if (sheet.rowCount > 2001) throw new Error("Maximum 2,000 rows per import.");
  const rows: string[][] = [];
  sheet.eachRow((row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (c, n) => {
      cells[n - 1] =
        c.value instanceof Date ? c.value.toISOString().slice(0, 10) : c.text;
    });
    rows.push(cells);
  });
  return rows;
}
export function defaultMapping(headers: string[]) {
  const map: Record<string, number> = {};
  for (const f of importFields) {
    const i = headers.findIndex(
      (h) =>
        h.trim().toLowerCase() === f.toLowerCase() ||
        h.trim().toLowerCase() === fieldLabels[f].toLowerCase(),
    );
    map[f] = i;
  }
  return map;
}
export function previewImport(
  rows: string[][],
  mapping: Record<string, number>,
  s: State,
  actor: Actor,
) {
  const keys = new Set(s.lots.map(duplicateKey));
  return rows.map((row, index) => {
    const data: Record<string, unknown> = {};
    for (const f of importFields) {
      const val = row[mapping[f]]?.trim() || "";
      data[f] =
        f === "quantity"
          ? Number(val)
          : ["coa", "sds"].includes(f)
            ? ["yes", "true", "1"].includes(val.toLowerCase())
            : val;
    }
    try {
      const l = makeLot(data, actor);
      const key = duplicateKey(l);
      if (keys.has(key))
        return {
          index: index + 2,
          data,
          status: "Duplicate",
          error: "Plant / GRN / line / batch already present",
        };
      keys.add(key);
      return { index: index + 2, data, status: "Ready", error: "" };
    } catch (e) {
      return {
        index: index + 2,
        data,
        status: "Invalid",
        error: (e as Error).message,
      };
    }
  });
}
export function csvEscape(value: unknown) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadTemplate() {
  const sample = [
    "DEMO-GRN-001",
    "10",
    "",
    "DEMO-DO-001",
    "RM-1001",
    "Glycerin USP",
    "RM",
    "",
    "Demo Chem Industries",
    "DEMO-LOT-001",
    "1000",
    "kg",
    "2026-11-01",
    "",
    "2026-12-09",
    "Plant A",
    "Yes",
    "Yes",
  ];
  downloadBlob(
    new Blob(
      [importFields.join(",") + "\r\n" + sample.map(csvEscape).join(",")],
      { type: "text/csv;charset=utf-8" },
    ),
    "PQMS-incoming-template.csv",
  );
}
export function exportCsv(lots: Lot[]) {
  const rows = [
    [
      ...importFields,
      "status",
      "conformity",
      "disposition",
      "sapConfirmed",
      "warehouseReleased",
    ].join(","),
    ...lots.map((l) =>
      [
        ...importFields.map((f) => l[f]),
        l.status,
        l.conformity,
        l.disposition,
        l.sap?.at,
        l.warehouse?.at,
      ]
        .map(csvEscape)
        .join(","),
    ),
  ];
  downloadBlob(
    new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    "PQMS-incoming.csv",
  );
}

export function validateXlsxArchive(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  let end = -1;
  for (
    let i = buffer.byteLength - 22;
    i >= Math.max(0, buffer.byteLength - 65557);
    i--
  ) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Invalid Excel ZIP archive.");
  const entries = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true),
    total = 0;
  if (entries > 20000) throw new Error("Workbook has too many ZIP entries.");
  for (let i = 0; i < entries; i++) {
    if (
      offset + 46 > buffer.byteLength ||
      view.getUint32(offset, true) !== 0x02014b50
    )
      throw new Error("Invalid Excel ZIP directory.");
    total += view.getUint32(offset + 24, true);
    if (total > 50 * 1024 * 1024)
      throw new Error("Expanded workbook exceeds the 50 MB safety limit.");
    offset +=
      46 +
      view.getUint16(offset + 28, true) +
      view.getUint16(offset + 30, true) +
      view.getUint16(offset + 32, true);
  }
}
