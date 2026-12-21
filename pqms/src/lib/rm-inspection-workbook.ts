import type { RmInspectionReport } from "./rm-inspection-domain";
export async function createRmInspectionWorkbook(
  report: RmInspectionReport,
  template: { xlsx: string; sheet: string },
) {
  const Excel = (await import("exceljs/dist/exceljs.min.js")).default;
  const book = new Excel.Workbook();
  const bytes = Uint8Array.from(atob(template.xlsx), (c) => c.charCodeAt(0));
  await book.xlsx.load(bytes.buffer);
  const sheet = book.getWorksheet(template.sheet)!;
  const spec = report.specification.data,
    d = report.receipt.data;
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
