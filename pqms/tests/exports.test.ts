import test from "node:test";
import assert from "node:assert/strict";
import { seedState } from "../src/lib/seed";
import { createExportWorkbook } from "../src/lib/workbook";
import { createInspectionPdf } from "../src/lib/reports";
import {
  readImport,
  importFields,
  defaultMapping,
  previewImport,
} from "../src/lib/imports";
import { demoActors, emptyState } from "../src/lib/model";

test("Excel export roundtrips typed quantities, attempts, stickers and monthly summary", async () => {
  const s = seedState(),
    wb = await createExportWorkbook(s, s.lots),
    bytes = await wb.xlsx.writeBuffer();
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(bytes);
  assert.equal(copy.worksheets.length, 10);
  assert.equal(
    copy.getWorksheet("Incoming inspections")!.getRow(2).getCell(10).value,
    s.lots[0].quantity,
  );
  assert.equal(copy.getWorksheet("Incoming inspections")!.rowCount, 75);
  assert(copy.getWorksheet("Individual test results")!.rowCount > 50);
  assert.equal(
    copy.getWorksheet("Sticker issuance")!.rowCount,
    s.stickers.length + 1,
  );
});
test("XLSX import maps date, material line, quantity and flags", async () => {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const wb = new ExcelJS.Workbook(),
    ws = wb.addWorksheet("SAP export");
  ws.addRow([...importFields]);
  ws.addRow([
    "GRN-IMPORT",
    "10",
    "",
    "DO-IMPORT",
    "RM-1001",
    "Glycerin USP",
    "RM",
    "",
    "Demo Chem Industries",
    "BATCH-IMPORT",
    1000,
    "kg",
    new Date("2026-11-01T00:00:00Z"),
    "",
    "2026-12-09",
    "Plant A",
    "Yes",
    "Yes",
  ]);
  const bytes = await wb.xlsx.writeBuffer(),
    file = new File([new Uint8Array(bytes)], "test.xlsx");
  const rows = await readImport(file);
  const preview = previewImport(
    rows.slice(1),
    defaultMapping(rows[0]),
    emptyState(),
    demoActors[3],
  );
  assert.equal(preview[0].status, "Ready");
  assert.equal(preview[0].data.quantity, 1000);
  assert.equal(preview[0].data.manufactured, "2026-11-01");
  assert.equal(preview[0].data.coa, true);
});
test("all controlled PDF form types generate populated printable documents", () => {
  const s = seedState(),
    l = s.lots.find((l) => l.category === "PM" && l.status === "Approved")!;
  for (const kind of [
    "Master report",
    "Attribute inspection",
    "Variable testing",
    "Functional testing",
    "Traceability history",
  ] as const) {
    const doc = createInspectionPdf(l, kind, s);
    const data = doc.output();
    assert(data.startsWith("%PDF-"));
    assert(data.includes(l.grn));
    assert(data.includes("PREMIER CENTRE GROUP"));
    assert(doc.getNumberOfPages() >= 1);
  }
});
