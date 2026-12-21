import { test } from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { createRmInspectionWorkbook } from "../src/lib/rm-inspection-workbook";
import type { RmInspectionReport } from "../src/lib/rm-inspection-domain";
test("Direct-template download preserves original report title, rich text, headers, layout, logo and blank approval section", async () => {
  const source = new Excel.Workbook(),
    s = source.addWorksheet("Synthetic material");
  s.mergeCells("A4:D4");
  s.getCell("A4").value =
    "RAW MATERIAL SPECIFICATION & INCOMING INSPECTION REPORT";
  s.getCell("A4").font = { name: "Arial", size: 10, bold: true };
  s.getCell("F4").value = "QA-FO-G33-05";
  s.getCell("F5").value = new Date("2026-07-21");
  s.getCell("F5").numFmt = "dd mmmm yyyy";
  s.getCell("F7").value = "Revision No :";
  s.getCell("B7").value = "Synthetic material";
  s.getCell("B8").value = "Synthetic supplier";
  s.getCell("B9").value = "Synthetic manufacturer";
  s.getCell("B10").value = 100075;
  s.getCell("E10").value = "Category";
  s.getCell("B13").value = "Store dry";
  s.getCell("A17").value = "Lot No  / Batch No ";
  s.getCell("D17").value = "Analysis No";
  s.getCell("D19").value = "Sampling Size";
  s.getCell("A23").value = "pH";
  s.getCell("B23").value = {
    richText: [{ font: { bold: true }, text: "8.0" }, { text: " - 8.6" }],
  };
  s.getCell("C23").value = "TDS";
  s.getCell("D23").value = "Supplier COA";
  s.mergeCells("E23:F23");
  s.getCell("A34").value = "Raw Material Specification Approved by";
  s.getCell("D38").value = "Inspected and Released by";
  s.getCell("D37").value = "Inspection Remarks";
  for (let i = 1; i <= 6; i++) s.getColumn(i).width = i === 2 ? 32 : 18;
  s.getRow(23).height = 42;
  s.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    printArea: "A1:F48",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
    margins: {
      left: 0.2,
      right: 0.2,
      top: 0.3,
      bottom: 0.3,
      header: 0.1,
      footer: 0.1,
    },
  };
  const image = source.addImage({
    base64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1kAAAAASUVORK5CYII=",
    extension: "png",
  });
  s.addImage(image, "A1:B2");
  const template = {
    xlsx: Buffer.from(await source.xlsx.writeBuffer()).toString("base64"),
    sheet: s.name,
  };
  const report = {
    status: "Approved",
    specification: {
      status: "Template",
      revision: 1,
      approved_by: null,
      approved_at: null,
      data: {
        materialName: "Synthetic material",
        supplierName: "Synthetic supplier",
        manufacturer: "Synthetic manufacturer",
        itemCode: "100075",
        category: "Category",
        precautions: "Store dry",
        parameters: [
          {
            id: "p23",
            row: 23,
            name: "pH",
            specification: "8.0 - 8.6",
            reference: "TDS",
            method: "Supplier COA",
          },
        ],
        formNumber: "QA-FO-G33-05",
        preparedBy: "",
        preparedPosition: "",
        preparedDate: "",
      },
    },
    receipt: {
      analysis_no: "SYN-001",
      data: { deliveryOrder: "DO", lotNumber: "LOT", quantity: 10, expiry: "" },
      received_date: "2026-12-21",
    },
    data: {
      samplingSize: "100 g",
      coaReceived: true,
      remarks: "",
      coaReference: "SYN-COA",
      results: { p23: { actual: "", conformity: "Conform" } },
    },
    released_by: "Synthetic Farez",
    released_at: "2026-12-21T08:00:00Z",
  } as unknown as RmInspectionReport;
  const output = await createRmInspectionWorkbook(report, template),
    result = new Excel.Workbook();
  await result.xlsx.load((await output.xlsx.writeBuffer()) as any);
  const r = result.worksheets[0];
  assert.equal(r.getCell("A4").text, s.getCell("A4").text);
  assert.deepEqual(r.getCell("A4").font, s.getCell("A4").font);
  assert.deepEqual(r.getCell("B23").value, s.getCell("B23").value);
  assert.equal(r.getCell("B10").value, 100075);
  assert.equal(r.getCell("F7").text, "Revision No :");
  assert.deepEqual(r.model.merges, s.model.merges);
  assert.equal(r.getImages().length, 1);
  assert.equal(r.getRow(23).height, 42);
  assert.equal(r.getColumn(2).width, 32);
  assert.equal(r.pageSetup.printArea, "A1:F48");
  assert.deepEqual(r.pageSetup.margins, s.pageSetup.margins);
  assert.equal(r.getCell("C35").value, null);
  assert.equal(r.getCell("B17").text, "LOT");
  assert.equal(r.getCell("E17").text, "SYN-001");
  assert.equal(r.getCell("E23").text, "Conform");
  assert.equal(r.getCell("F39").text, "Synthetic Farez");
});
