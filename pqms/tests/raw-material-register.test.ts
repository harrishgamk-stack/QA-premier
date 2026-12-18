import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import {
  rmNewDraft,
  rmQuantityKg,
  rmSelectMaterial,
  validateRmDraft,
  rmInspectionStatus,
  rmParseQuantity,
  rmNumberPrefix,
  rmReviewIssues,
  type RmBootstrap,
  type RmRecord,
  type RmMaterial,
} from "../src/lib/rm-domain";
import {
  createRmWorkbook,
  parseRmRegister,
  parseRmMasterWorkbook,
} from "../src/lib/rm-workbook";
import type { Actor } from "../src/lib/model";
const actor: Actor = {
  id: "fixture-qa",
  name: "Synthetic inspector",
  role: "QA Inspector",
  plants: ["Plant A"],
};
const supplier = {
  id: "supplier-fixture",
  code: "SUP-FIX",
  name: "Synthetic supplier",
  contact: "",
  approval: "Approved" as const,
  active: true,
  version: 1,
};
const alternate = {
  ...supplier,
  id: "alternate-fixture",
  code: "ALT-FIX",
  name: "Synthetic alternative",
};
const material: RmMaterial = {
  id: "material-fixture",
  code: "MAT-FIX",
  name: "Synthetic raw material",
  default_supplier_id: supplier.id,
  suppliers: [supplier.id, alternate.id],
  default_plant: "GMP",
  uom: "drum",
  kg_factor: 25,
  active: true,
  version: 1,
};
const master: RmBootstrap = {
  suppliers: [supplier, alternate],
  materials: [material],
  mapping: [
    { code: "GMP", plant_id: "A" },
    { code: "LD", plant_id: "C" },
  ],
  numbering: null,
};
test("pack expressions calculate explicit mass and reject arbitrary formulas", () => {
  assert.deepEqual(rmParseQuantity("25 × 20 KG"), {
    quantity: 25,
    kg: 500,
    uom: "pack (20 KG)",
  });
  assert.deepEqual(rmParseQuantity("20,000KG"), {
    quantity: 20000,
    kg: 20000,
    uom: "kg",
  });
  assert.equal(rmParseQuantity("50GM")?.kg, 0.05);
  for (const invalid of ["2 X 0KG", "-2KG", "=2*25", "5 L", "25 X unknown"])
    assert.equal(rmParseQuantity(invalid), null);
  assert.equal(rmNumberPrefix("R{Y}{MM}", "2026-12-18"), "R612");
  assert.equal(rmNumberPrefix("R{Y}{MM}", "2027-01-01"), "R701");
});
test("historical register carries grouped dates, preserves missing quantities and malformed expiry text", async () => {
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet("Synthetic source");
  const cols = [1, 2, 4, 9, 11, 13, 14, 16, 20, 21, 24, 25, 26, 27];
  ["DATE", "ANALYSIS NO.", "RAW MATERIAL"].forEach(
    (v, i) => (sheet.getCell(4, cols[i]).value = v),
  );
  const sourceRows = [
    [
      new Date("2026-11-02T00:00:00Z"),
      "SYN-NOV-001",
      material.name,
      "SYN-DO",
      "25 X 20KG",
      400,
      "LOT1",
      supplier.name,
      "OK",
      "",
      "AP",
      "A",
      "Source inspector",
      "23/47/2028",
    ],
    [
      " ",
      "SYN-NOV-002",
      material.name,
      "",
      null,
      null,
      "LOT2",
      supplier.name,
      "OK",
      "",
      "AP",
      "A",
      "Source inspector",
      null,
    ],
  ];
  sourceRows.forEach((r, i) =>
    r.forEach((v, j) => (sheet.getCell(i + 5, cols[j]).value = v)),
  );
  const parsed = await parseRmRegister(
    (await book.xlsx.writeBuffer()) as ArrayBuffer,
    master,
  );
  assert.equal(parsed.rows.length, 2);
  assert(parsed.rows.every((r) => r.errors.length === 0));
  assert.equal(parsed.rows[1].draft?.date, "2026-11-02");
  assert.equal(parsed.rows[1].draft?.quantity, null);
  assert.equal(parsed.rows[0].draft?.qtyKg, 400);
  assert.equal(parsed.rows[0].historical.expiry, "23/47/2028");
  assert.equal(parsed.rows[0].draft?.expiry, "");
  assert.equal(parsed.rows[0].draft?.sta, "AP");
  assert.equal(parsed.rows[0].warnings?.length, 2);
});
const complete = () => ({
  ...rmNewDraft(material),
  date: "2026-12-18",
  deliveryOrder: "SYN-DO-001",
  quantity: 2,
  qtyKg: 50,
  lotNumber: "SYN-LOT-001",
  expiry: "2027-12-18",
});
const record = (index = 1): RmRecord => ({
  id: `record-${index}`,
  analysis_no: `SYN/${String(index).padStart(4, "0")}`,
  received_date: "2026-12-18",
  material_id: material.id,
  supplier_id: supplier.id,
  business_plant: "GMP",
  plant_id: "A",
  data: {
    ...complete(),
    material,
    supplier,
    sign: actor.name,
    signerId: actor.id,
    signedAt: "2026-12-18T00:00:00Z",
  },
  version: 1,
  lot_id: null,
  status: "Pending inspection",
  coa: "Pending verification",
  voided: false,
  created_at: "2026-12-18T00:00:00Z",
  updated_at: "2026-12-18T00:00:00Z",
});
test("review queue clears confirmed corrections while retaining source provenance", () => {
  const row = record();
  row.data.quantity = null;
  row.data.qtyKg = null;
  row.data.deliveryOrder = "";
  row.data.historical = {
    analysisNo: row.analysis_no,
    coa: "OK",
    sign: "Source QA",
    source: "fixture.xlsx",
    row: 5,
    expiry: "23/47/2028",
  };
  row.data.expiry = "";
  assert.equal(rmReviewIssues(row).length, 4);
  row.data.quantity = 50;
  row.data.quantityText = "50 X 25KG";
  row.data.qtyKg = 1000;
  row.data.deliveryOrder = "Confirmed source DO";
  row.data.expiry = "2028-07-23";
  assert.equal(rmReviewIssues(row).length, 1);
  row.data.qtyKg = 1250;
  assert.deepEqual(rmReviewIssues(row), []);
  assert.equal(row.data.historical.expiry, "23/47/2028");
  row.voided = true;
  row.data.quantity = null;
  assert.deepEqual(rmReviewIssues(row), []);
});
test("Material selection supplies reliable defaults, alternate deliveries never mutate the master, and next batches clear delivery fields", () => {
  const selected = rmSelectMaterial(rmNewDraft(), material);
  assert.equal(selected.supplierId, supplier.id);
  assert.equal(selected.plant, "GMP");
  assert.equal(selected.coa, "Pending verification");
  assert.equal(rmNewDraft().plant, "");
  const input = validateRmDraft(
    actor,
    { ...complete(), supplierId: alternate.id, qtyKg: 999 },
    master,
  );
  assert.equal(input.qtyKg, 50);
  assert.equal(material.default_supplier_id, supplier.id);
  const next = rmNewDraft(material, alternate.id);
  assert.equal(next.supplierId, alternate.id);
  for (const key of [
    "deliveryOrder",
    "lotNumber",
    "expiry",
    "remarks",
    "sta",
    "coaReason",
  ] as const)
    assert.equal(next[key], "");
  assert.equal(next.quantity, 0);
  assert(!next.coaPresent);
});
test("Validation requires authorized QA, positive quantities, actual plant mapping and explicit COA verification evidence", () => {
  assert.throws(
    () => validateRmDraft({ ...actor, role: "Warehouse" }, complete(), master),
    /authorized QA/,
  );
  assert.throws(
    () => validateRmDraft(actor, { ...complete(), plant: "LD" }, master),
    /access/,
  );
  assert.throws(
    () => validateRmDraft(actor, complete(), { ...master, mapping: [] }),
    /mapped/,
  );
  assert.throws(
    () => validateRmDraft(actor, { ...complete(), quantity: 0 }, master),
    /positive/,
  );
  assert.throws(
    () => validateRmDraft(actor, { ...complete(), date: "2026-02-30" }, master),
    /valid date/,
  );
  assert.throws(
    () =>
      validateRmDraft(
        actor,
        {
          ...complete(),
          coa: "Verified",
          coaPresent: false,
          coaReason: "Checked",
        },
        master,
      ),
    /present/,
  );
  assert.throws(
    () =>
      validateRmDraft(
        actor,
        { ...complete(), coa: "Verified", coaPresent: true },
        master,
      ),
    /reference/,
  );
  assert.equal(rmQuantityKg(3, null, 7), 7);
  assert.equal(rmQuantityKg(3, null, null), null);
  assert.throws(() => rmQuantityKg(Infinity, 10, null), /positive/);
  assert.equal(rmInspectionStatus(undefined), "Pending inspection");
  assert.equal(rmInspectionStatus("Quarantined"), "On hold");
  assert.equal(rmInspectionStatus("Approved", true), "Voided");
});
test("Old conversion snapshots survive master changes and authorized reasoned corrections", () => {
  const prior = record();
  const changed = { ...master, materials: [{ ...material, kg_factor: 99 }] };
  const result = validateRmDraft(
    actor,
    { ...complete(), version: 1, reason: "Correct the intake remark" },
    changed,
    prior,
  );
  assert.equal(result.qtyKg, 50);
  const remapped = {
    ...changed,
    mapping: [{ code: "GMP" as const, plant_id: "C" as const }],
  };
  assert.equal(
    validateRmDraft(
      actor,
      {
        ...complete(),
        version: 1,
        reason: "Preserve the original security plant",
      },
      remapped,
      prior,
    ).qtyKg,
    50,
  );
});
test("Blank original-layout register ignores template-only COA, STA, plant and name rows", async () => {
  const bytes = await readFile(
      "public/templates/raw-material-incoming-blank.xlsx",
    ),
    book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as never);
  const sheet = book.worksheets[0];
  sheet.getCell("T5").value = "OK";
  sheet.getCell("X5").value = "STA";
  sheet.getCell("Y5").value = "LD";
  sheet.getCell("Z5").value = "Synthetic source sign";
  const parsed = await parseRmRegister(
    (await book.xlsx.writeBuffer()) as ArrayBuffer,
    master,
  );
  assert.equal(parsed.rows.length, 0);
  assert(parsed.ignored >= 225);
  const blank = new ExcelJS.Workbook();
  await blank.xlsx.load(bytes as never);
  for (let n = 5; n <= 229; n++)
    for (let c = 1; c <= 28; c++)
      assert.equal(blank.worksheets[0].getCell(n, c).value, null);
});
test("Original-layout export keeps typed values, merges and footer, roundtrips historical references, and paginates beyond 225 rows", async () => {
  const bytes = await readFile(
      "public/templates/raw-material-incoming-blank.xlsx",
    ),
    footer = {
      preparedBy: "Synthetic preparer",
      receivedBy: "Synthetic receiver",
      date: "2026-12-18",
    };
  const rows = Array.from({ length: 226 }, (_, i) => record(i + 1));
  rows[0].data = {
    ...rows[0].data,
    sta: "Manual STA",
    remarks: "=not-an-executable-formula",
  };
  const book = await createRmWorkbook(
      rows,
      bytes as unknown as ArrayBuffer,
      footer,
    ),
    saved = await book.xlsx.writeBuffer(),
    reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(saved as never);
  assert.equal(
    reopened.getWorksheet("Sheet1")!.getCell("B5").value,
    "SYN/0001",
  );
  assert.equal(
    reopened.getWorksheet("Register 2")!.getCell("B5").value,
    "SYN/0226",
  );
  assert.equal(reopened.getWorksheet("Sheet1")!.getCell("K5").value, 2);
  assert(reopened.getWorksheet("Sheet1")!.getCell("A5").value instanceof Date);
  assert.equal(
    reopened.getWorksheet("Sheet1")!.getCell("E232").value,
    footer.preparedBy,
  );
  assert.equal(
    reopened.getWorksheet("Sheet1")!.getCell("Q232").value,
    footer.receivedBy,
  );
  assert.equal(
    reopened.getWorksheet("Sheet1")!.getCell("U5").type,
    ExcelJS.ValueType.String,
  );
  assert.equal(
    reopened.getWorksheet("Sheet1")!.getCell("X5").value,
    "Manual STA",
  );
  const original = new ExcelJS.Workbook();
  await original.xlsx.load(bytes as never);
  assert.deepEqual(
    reopened.getWorksheet("Sheet1")!.model.merges.slice().sort(),
    original.worksheets[0].model.merges.slice().sort(),
  );
  assert.equal(
    reopened.getWorksheet("Sheet1")!.pageSetup.scale,
    original.worksheets[0].pageSetup.scale,
  );
  const parsed = await parseRmRegister(saved as ArrayBuffer, master);
  assert.equal(parsed.rows.length, 226);
  assert.equal(parsed.rows[0].analysisNo, "SYN/0001");
  assert.equal(parsed.rows[0].draft?.quantity, 2);
  assert.equal(parsed.rows[0].historical.sign, actor.name);
  assert.equal(parsed.rows[0].draft?.coa, "Pending verification");
  assert.equal(parsed.rows[0].errors.length, 0);
});
test("Bulk master preview identifies missing data and imports suppliers pending manual approval", async () => {
  const book = new ExcelJS.Workbook(),
    suppliers = book.addWorksheet("Suppliers");
  suppliers.addRow(["Supplier Code", "Supplier Name", "Contact", "Approval"]);
  suppliers.addRow(["NEW-SUP", "Synthetic imported supplier", "", "Approved"]);
  const parsed = await parseRmMasterWorkbook(
    (await book.xlsx.writeBuffer()) as ArrayBuffer,
    master,
  );
  assert.equal(parsed.rows.length, 1);
  assert.equal((parsed.rows[0].data as typeof supplier).approval, "Pending");
  suppliers.addRow(["NEW-SUP", "Duplicate synthetic supplier"]);
  const duplicate = await parseRmMasterWorkbook(
    (await book.xlsx.writeBuffer()) as ArrayBuffer,
    master,
  );
  assert(duplicate.errors.some((error) => error.includes("Duplicate")));
});
