import type { RmInspectionReport } from "./rm-inspection-domain";
import { restoreRmFormLayout, type RmFormTemplate } from './rm-form-layout';
export async function createRmInspectionWorkbook(
  report: RmInspectionReport,
  template: RmFormTemplate,
) {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default;
  const book = new Excel.Workbook();
  const bytes = Uint8Array.from(atob(template.xlsx), (c) => c.charCodeAt(0));
  await book.xlsx.load(bytes.buffer);
  const sheet = book.getWorksheet(template.sheet)!;
  if (!sheet) throw new Error('The original report worksheet is unavailable.');
  restoreRmFormLayout(sheet, template);
  const spec = report.specification.data,
    d = report.receipt.data;
  if (spec.exportBaseParameterCount !== undefined) {
    const start = 23,
      oldCount = spec.exportBaseParameterCount,
      count = spec.parameters.length,
      delta = count - oldCount,
      last = sheet.rowCount;
    if (
      !Number.isInteger(oldCount) ||
      oldCount < 1 ||
      oldCount > 100 ||
      count < 1 ||
      count > 100
    )
      throw new Error("Invalid supplier COA template layout.");
    const styles = Array.from({ length: 6 }, (_, index) =>
      structuredClone(sheet.getCell(start, index + 1).style),
    );
    const height = sheet.getRow(start).height || 24;
    const ranges = (sheet.model.merges || []).map((range) => {
      const m = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
      if (!m) throw new Error("Unsupported form merge.");
      return {
        range,
        left: m[1],
        top: Number(m[2]),
        right: m[3],
        bottom: Number(m[4]),
      };
    });
    const parameterMerges = ranges.filter(
      (r) => r.top === start && r.bottom === start,
    );
    for (const r of ranges) sheet.unMergeCells(r.range);
    sheet.spliceRows(
      start,
      oldCount,
      ...Array.from({ length: count }, () => Array(6).fill(null)),
    );
    for (const r of ranges) {
      if (r.bottom < start) sheet.mergeCells(r.range);
      else if (r.top >= start + oldCount)
        sheet.mergeCells(
          `${r.left}${r.top + delta}:${r.right}${r.bottom + delta}`,
        );
      else if (r.top < start || r.bottom >= start + oldCount)
        throw new Error("Form merge crosses the parameter table.");
    }
    for (let i = 0; i < count; i++) {
      const row = start + i;
      for (let col = 1; col <= 6; col++) {
        sheet.getCell(row, col).style = structuredClone(styles[col - 1]);
        sheet.getCell(row, col).alignment = {
          ...sheet.getCell(row, col).alignment,
          wrapText: true,
          vertical: "middle",
        };
      }
      for (const merge of parameterMerges)
        sheet.mergeCells(`${merge.left}${row}:${merge.right}${row}`);
      const p = spec.parameters[i],
        values = [p.name, p.specification, p.reference, p.method];
      const lines = values.map((value, index) =>
        value
          .split("\n")
          .reduce(
            (total, line) =>
              total +
              Math.max(
                1,
                Math.ceil(
                  line.length /
                    Math.max(
                      10,
                      (sheet.getColumn(index + 1).width || 20) * 1.1,
                    ),
                ),
              ),
            0,
          ),
      );
      sheet.getRow(row).height = Math.min(
        409.5,
        Math.max(height, Math.max(...lines) * 12 + 6),
      );
    }
    sheet.pageSetup.printArea = `A1:F${last + delta}`;
    if (count > 22) {
      sheet.pageSetup.fitToPage = true;
      sheet.pageSetup.fitToWidth = 1;
      sheet.pageSetup.fitToHeight = 0;
      sheet.pageSetup.printTitlesRow = "1:22";
    }
  }
  const write = (row: number, col: number, value: string | number | null) => {
    const cell = sheet.getCell(row, col);
    if (cell.value == null && (value == null || value === "")) return;
    if (cell.value != null && String(value ?? "").trim() === cell.text.trim())
      return;
    cell.value = value;
  };
  write(7, 2, spec.materialName);
  write(8, 2, spec.supplierName);
  write(9, 2, spec.manufacturer);
  if (String(sheet.getCell("B10").value ?? "").trim() !== spec.itemCode.trim())
    write(10, 2, spec.itemCode);
  write(10, 5, spec.category);
  if (report.specification.status !== "Template")
    sheet.getCell("F7").value =
      `Revision No : ${report.specification.revision}`;
  let precautionsRow = 11;
  for (const r of [11, 12, 13])
    if (sheet.getCell(r, 2).value != null && sheet.getCell(r, 2).text.trim())
      precautionsRow = r;
  write(precautionsRow, 2, spec.precautions);
  const date = (s: string) =>
    !s
      ? ""
      : s.includes("T")
        ? new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Kuala_Lumpur",
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          }).format(new Date(s))
        : /^\d{4}-\d{2}-\d{2}$/.test(s)
          ? s.split("-").reverse().join("/")
          : s;
  const labels: Record<string, string | number | null> = {
    "DO No": d.deliveryOrder,
    "Lot No / Batch No": d.lotNumber,
    "Quantity Received": d.quantityText || d.quantity,
    "Expiry / Retest Date": date(d.expiry),
    "COA received (Yes/No)": report.data.coaReceived ? "Yes" : "No",
    "Analysis No": report.receipt.analysis_no,
    "Date Received": date(report.receipt.received_date),
    "Sampling Size": report.data.samplingSize,
  };
  let preparedRow = 0,
    approvedRow = 0,
    releaseRow = 0,
    remarksRow = 0;
  const text = (row: number, col: number) =>
    sheet.getCell(row, col).value == null
      ? ""
      : sheet.getCell(row, col).text.trim();
  sheet.eachRow((row, n) => {
    for (const col of [1, 4]) {
      const label = text(n, col).replace(/\s+/g, " ");
      if (label in labels) write(n, col + 1, labels[label]);
    }
    if (!preparedRow && text(n, 1).includes("Specification Prepared"))
      preparedRow = n;
    if (!approvedRow && text(n, 1).includes("Specification Approved"))
      approvedRow = n;
    if (!releaseRow && text(n, 4).includes("Inspected and Released"))
      releaseRow = n;
    if (!remarksRow && text(n, 4) === "Inspection Remarks") remarksRow = n;
    for (const col of [5]) {
      const t = text(n, col);
      if (/\(\s*\)\s*(Approved|Quarantined|Rejected)/.test(t))
        row.getCell(col).value = t.replace(
          /\(\s*\)/,
          t.includes(report.status) && report.status !== "Draft"
            ? "( ✓ )"
            : "(    )",
        );
    }
  });
  for (const p of spec.parameters) {
    write(p.row, 1, p.name);
    write(p.row, 2, p.specification);
    write(p.row, 3, p.reference);
    write(p.row, 4, p.method);
    const r = report.data.results[p.id];
    write(
      p.row,
      5,
      r ? [r.actual, r.conformity].filter(Boolean).join(" — ") : "",
    );
  }
  if (preparedRow) {
    write(preparedRow + 1, 3, spec.preparedBy);
    write(preparedRow + 2, 3, spec.preparedPosition);
    write(preparedRow + 3, 3, date(spec.preparedDate));
  }
  if (approvedRow) {
    write(approvedRow + 1, 3, report.specification.approved_by || "");
    write(approvedRow + 3, 3, date(report.specification.approved_at || ""));
  }
  if (releaseRow) {
    write(releaseRow + 1, 6, report.released_by || "");
    write(releaseRow + 3, 6, date(report.released_at || ""));
  }
  if (remarksRow)
    write(
      remarksRow,
      5,
      [
        report.status === "Draft" ? "DRAFT — not released" : "",
        report.data.remarks,
        report.data.coaReference ? `COA: ${report.data.coaReference}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  book.creator = "Premier Centre Group";
  book.title = `${spec.formNumber} — ${report.receipt.analysis_no}`;
  return book;
}
