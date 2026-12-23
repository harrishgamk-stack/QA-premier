import { test } from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { createRmInspectionWorkbook } from "../src/lib/rm-inspection-workbook";
import type { RmInspectionReport } from "../src/lib/rm-inspection-domain";
import { rmFormMerges, restoreRmFormMerges, restoreRmFormLayout } from '../src/lib/rm-form-layout';

test('Private original-form metadata restores legacy copied merges without changing cell styles or values', async()=>{
 const source=new Excel.Workbook(),form=source.addWorksheet('Synthetic G33');
 form.mergeCells('A4:D5');form.getCell('A4').value='RAW MATERIAL SPECIFICATION & INCOMING INSPECTION REPORT';
 form.mergeCells('B7:E7');form.getCell('B7').value='Synthetic material';form.getCell('B7').font={bold:true,name:'Arial'};
 form.mergeCells('E23:F23');form.getCell('E23').value='Saved result';form.mergeCells('A34:A37');form.getCell('A34').value='Specification Approved by';
 form.pageSetup.printArea='A1:F48';form.getColumn(2).width=31;form.getRow(23).height=38;
 const legacy=new Excel.Workbook(),copied=legacy.addWorksheet(form.name);copied.model=structuredClone({...form.model,media:[]});
 assert.equal(copied.model.merges.length,0,'Reproduces the legacy ExcelJS model-setter loss');
 assert.throws(()=>restoreRmFormMerges(copied),/layout is unavailable/);
 restoreRmFormMerges(copied,form.model.merges);
 const output=new Excel.Workbook();await output.xlsx.load(await legacy.xlsx.writeBuffer() as any);const restored=output.worksheets[0];
 assert.deepEqual(restored.model.merges,form.model.merges);assert.equal(restored.getCell('A4').text,form.getCell('A4').text);
 assert.equal(restored.getCell('E23').text,'Saved result');assert.deepEqual(restored.getCell('B7').font,form.getCell('B7').font);
 assert.equal(restored.getColumn(2).width,31);assert.equal(restored.getRow(23).height,38);assert.equal(restored.pageSetup.printArea,'A1:F48');
 restoreRmFormMerges(restored,form.model.merges);assert.deepEqual(restored.model.merges,form.model.merges,'Repair is idempotent');
 restoreRmFormLayout(restored,{merges:form.model.merges,printArea:null});assert.equal(restored.pageSetup.printArea,undefined,'An original default print area is preserved');
 for(const bad of [[],['A1:Z2'],['A0:B3'],['A1:B300'],['A1:B2','A1:B2']])assert.throws(()=>rmFormMerges(bad));
});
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

test("Supplier-created templates expand and shrink the original parameter table while preserving footer merges and fresh results", async () => {
  const base = new Excel.Workbook(),
    sheet = base.addWorksheet("Original G33");
  sheet.getCell("A4").value =
    "RAW MATERIAL SPECIFICATION & INCOMING INSPECTION REPORT";
  sheet.mergeCells("A4:D4");
  sheet.getCell("F4").value = "QA-FO-G33-05";
  sheet.getCell("F7").value = "Revision No :";
  sheet.getCell("B7").value = "Old material";
  sheet.getCell("B8").value = "Old supplier";
  sheet.getCell("B9").value = "Old manufacturer";
  sheet.getCell("B10").value = 123;
  sheet.getCell("B13").value = "Old storage";
  for (const row of [23, 24]) {
    sheet.getCell(row, 1).value = "OLD PARAMETER";
    sheet.getCell(row, 2).value = "OLD SPEC";
    sheet.getCell(row, 5).value = "OLD BATCH RESULT";
    sheet.mergeCells(`E${row}:F${row}`);
    sheet.getRow(row).height = 30;
  }
  sheet.getCell("A25").value = "Raw Material Specification Prepared by";
  sheet.mergeCells("A25:A28");
  sheet.getCell("A29").value = "Raw Material Specification Approved by";
  sheet.mergeCells("A29:A32");
  sheet.getCell("D33").value = "Inspected and Released by";
  sheet.getCell("D37").value = "Inspection Remarks";
  sheet.getCell("D42").value = "Verified by";
  sheet.pageSetup.printArea = "A1:F42";
  const template = {
    sheet: sheet.name,
    xlsx: Buffer.from(await base.xlsx.writeBuffer()).toString("base64"),
  };
  for (const count of [1, 3, 30]) {
    const parameters = Array.from({ length: count }, (_, i) => ({
      id: `p${23 + i}`,
      row: 23 + i,
      name: `New parameter ${i + 1}`,
      specification: `New specification ${i + 1}`,
      reference: "Supplier COA",
      method: "As per COA supplier",
      min: null,
      max: null,
    }));
    const report = {
      status: "Approved",
      specification: {
        status: "Template",
        revision: 1,
        approved_by: null,
        approved_at: null,
        data: {
          materialName: "New material",
          supplierName: "New supplier",
          manufacturer: "",
          itemCode: "",
          category: "",
          precautions: "",
          parameters,
          formNumber: "QA-FO-G33-05",
          preparedBy: "",
          preparedPosition: "",
          preparedDate: "",
          exportBaseParameterCount: 2,
        },
      },
      receipt: {
        analysis_no: "SYN-COA",
        received_date: "2026-12-22",
        data: {
          deliveryOrder: "NEW-DO",
          lotNumber: "NEW-LOT",
          quantity: 5,
          expiry: "",
        },
      },
      data: {
        samplingSize: "100 g",
        coaReceived: true,
        coaReference: "New supplier COA",
        remarks: "",
        results: Object.fromEntries(
          parameters.map((p) => [p.id, { actual: "", conformity: "Conform" }]),
        ),
      },
      released_by: "Synthetic Farez",
      released_at: "2026-12-22T08:00:00Z",
    } as unknown as RmInspectionReport;
    const output = await createRmInspectionWorkbook(report, template),
      reloaded = new Excel.Workbook();
    await reloaded.xlsx.load((await output.xlsx.writeBuffer()) as any);
    const s = reloaded.worksheets[0],
      delta = count - 2;
    assert.equal(
      s.getCell("A4").text,
      "RAW MATERIAL SPECIFICATION & INCOMING INSPECTION REPORT",
    );
    assert.equal(
      s.getCell(25 + delta, 1).text,
      "Raw Material Specification Prepared by",
    );
    assert.equal(s.getCell(33 + delta, 4).text, "Inspected and Released by");
    assert.equal(s.getCell(34 + delta, 6).text, "Synthetic Farez");
    assert(s.model.merges.includes(`A${25 + delta}:A${28 + delta}`));
    assert.equal(s.pageSetup.printArea, `A1:F${42 + delta}`);
    for (const p of parameters) {
      assert.equal(s.getCell(p.row, 1).text, p.name);
      assert.equal(s.getCell(p.row, 5).text, "Conform");
    }
    const values: string[] = [];
    s.eachRow((r) =>
      r.eachCell((c) => {
        if (c.value != null) values.push(c.text);
      }),
    );
    assert(
      !values.some((v) =>
        /OLD BATCH RESULT|OLD SPEC|OLD PARAMETER|Old material|Old manufacturer/.test(
          v,
        ),
      ),
    );
    if (count > 22) {
      assert.equal(s.pageSetup.fitToHeight, 0);
      assert.equal(s.pageSetup.printTitlesRow, "1:22");
    }
  }
});
