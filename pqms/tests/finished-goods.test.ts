import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { applyFgChanges, fgMonthsBetween, validateFgCells } from "../src/lib/fg-domain";
import { fgCanEdit, fgIntakeFieldColumns, fgMicroTestColumns, fgNewCells, fgStaffSeed, type FgRow } from "../src/lib/fg-model";
import { createFgWorkbook, parseFgWorkbook } from "../src/lib/fg-workbook";
import { visibleState } from "../src/lib/engine";
import { emptyState, type Actor } from "../src/lib/model";
import { fgEditorGroups } from "../src/lib/fg-editor-layout";

const person = (id: string): Actor => {
  const staff = fgStaffSeed.find((item) => item.staff_id === id)!;
  return { id, name: staff.name, role: "Finished Goods", plants: [], finishedGoods: { staffId: id, department: staff.department, sections: staff.sections } };
};
const batch = (): FgRow => { const cells = Array(19).fill(""); cells[0] = "FG-TEST-001"; cells[4] = "Synthetic test product"; return { id: "test-row", month: "2026-12", sequence: 1, version: 1, cells }; };

test("Requested layout groups every field once and moves mixing into Approval checks", () => {
  assert.equal(fgEditorGroups[0].label, "Batch details & testing");
  assert.deepEqual(fgIntakeFieldColumns, [[0,2,3,9,4], [5,6,7,8]]);
  assert.deepEqual(fgEditorGroups.find(section => section.id === "checks")?.columns, [1,10,11,12,13]);
  assert.deepEqual(fgEditorGroups.flatMap(section => [...section.columns]).sort((a,b) => a-b), Array.from({length:19},(_,index)=>index));
  assert(!fgCanEdit(person("sabrina"), 1));
  assert(fgCanEdit(person("rapidah"), 1));
});

test("Finished Goods grants follow every named workbook ownership band", () => {
  for (const id of ["sabrina", "dee"]) { assert(fgCanEdit(person(id), 9)); assert(!fgCanEdit(person(id), 10)); }
  for (const id of ["rapidah", "fatimah"]) { assert(fgCanEdit(person(id), 10)); assert(fgCanEdit(person(id), 13)); assert(!fgCanEdit(person(id), 14)); }
  for (const id of ["aireen", "masitah"]) { assert(fgCanEdit(person(id), 15)); assert(!fgCanEdit(person(id), 9)); }
  for (const id of ["ira", "renuka", "dines"]) { assert(fgCanEdit(person(id), 16)); assert(fgCanEdit(person(id), 18)); assert(!fgCanEdit(person(id), 15)); }
  for (let col = 0; col <= 15; col++) assert(fgCanEdit(person("kj"), col));
  for (let col = 16; col <= 18; col++) assert(!fgCanEdit(person("kj"), col));
});
test("KJ release records the real releasing name and cannot change warehouse columns", () => {
  const row = batch(); const next = applyFgChanges(row, person("kj"), { 14: "Y" }, "QA review completed");
  assert.equal(next[15], "KJ"); assert.equal(row.cells[14], "");
  assert.throws(() => applyFgChanges(row, person("kj"), { 15: "Another approver" }, "Change"), /signed-in/);
  assert.throws(() => applyFgChanges(row, person("kj"), { 16: "D" }, "Change"), /another department/);
});
test("Sabrina and warehouse cannot promote their column access", () => {
  assert.throws(() => applyFgChanges(batch(), person("sabrina"), { 14: "Y" }, "Change"), /another department/);
  assert.throws(() => applyFgChanges(batch(), person("ira"), { 5: "Pass" }, "Change"), /another department/);
  assert.throws(() => applyFgChanges(batch(), person("kj"), { 19: "injected" }, "Change"), /another department/);
  assert.throws(() => applyFgChanges(batch(), { id: "admin", name: "Admin", role: "Administrator", plants: [] }, { 14: "Y" }, "Change"), /no tracking edit access/);
});
test("Tracking updates require reasons and released QA inputs must be reopened", () => {
  const row = batch(); row.cells[14] = "Y"; row.cells[15] = "QA";
  assert.throws(() => applyFgChanges(row, person("sabrina"), { 5: "Fail" }, "Test correction"), /reopened/);
  assert.throws(() => applyFgChanges(row, person("ira"), { 16: "D" }, ""), /reason/);
  const dispatched = applyFgChanges(row, person("ira"), { 16: "D", 18: "DO-TEST-1" }, "Dispatched");
  assert.equal(dispatched[15], "QA"); assert.equal(dispatched[16], "D");
  assert.equal(applyFgChanges(row, person("kj"), { 14: "N", 5: "Fail" }, "Reopened for correction")[15], "");
});
test("Monthly ranges are inclusive and continue across years", () => {
  assert.deepEqual(fgMonthsBetween("2026-12", "2027-02"), ["2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(fgMonthsBetween("2027-04", "2027-04"), ["2027-04"]);
  assert.throws(() => fgMonthsBetween("2027-01", "2026-12"), /From month/);
  assert.throws(() => fgMonthsBetween("2026-13", "2027-01"), /valid year/);
  assert.throws(() => validateFgCells(Array(20).fill("")), /19 columns/);
});
test("Legacy numeric and blank identifiers survive edits to other permitted columns", () => {
  const numeric = batch(); numeric.cells[0] = 2026121601;
  const updated = applyFgChanges(numeric, person("ira"), { 16: "ND" }, "Warehouse update");
  assert.equal(updated[0], 2026121601);
  const legacy = batch(); legacy.cells[0] = "";
  assert.equal(applyFgChanges(legacy, person("ira"), { 16: "ND" }, "Warehouse update")[0], "");
  assert.throws(() => applyFgChanges(legacy, person("kj"), { 4: "New product" }, "", true), /Batch No/);
  assert.throws(() => applyFgChanges(batch(), person("kj"), { 0: "" }, "Clear identifier"), /Batch No/);
});
test("FG-only accounts cannot see incoming inspections, specs or audit records", () => {
  const state = emptyState(); state.version = 12; state.audit.push({ id: "x", actor: "Admin", actorId: "admin", role: "Administrator", at: "", action: "secret", reason: "", before: "private", after: "private" });
  const visible = visibleState(state, person("kj"));
  assert.equal(visible.version, 12); assert.deepEqual(visible.audit, []); assert.deepEqual(visible.lots, []); assert.deepEqual(visible.specs, []);
});
test("Original-layout month export preserves duplicates, dates, headers and year labels", async () => {
  const template = new Uint8Array(await readFile("public/templates/finished-goods-blank.xlsx")).buffer;
  const first = batch(); first.cells[1] = { date: "2026-12-16T10:30:00.000Z" }; first.cells[3] = { date: "2026-12-16T00:00:00.000Z" }; first.cells[18] = "=1+1";
  const second = { ...batch(), id: "second", sequence: 2 }; second.cells[4] = "Duplicate batch kept separately";
  const exported = await createFgWorkbook([second, first], "2026-12", "2027-02", [{ month: "2026-12", template_key: "DEC", count: 2 }], template);
  const copy = new ExcelJS.Workbook(); await copy.xlsx.load(await exported.xlsx.writeBuffer());
  assert.deepEqual(copy.worksheets.map((sheet) => sheet.name), ["DEC 2026", "JAN 2027", "FEB 2027"]);
  const dec = copy.getWorksheet("DEC 2026")!;
  assert.equal(dec.getCell("B6").value, "QA - Sabrina, Dee, & KJ"); assert.equal(dec.getCell("Q8").value, "Approved By");
  assert.equal(dec.getCell("B10").value, "FG-TEST-001"); assert.equal(dec.getCell("B11").value, "FG-TEST-001");
  assert(dec.getCell("E10").value instanceof Date); assert.equal(dec.getCell("T10").value, "=1+1");
  assert.notEqual(dec.getCell("T10").type, ExcelJS.ValueType.Formula);
  assert(dec.model.merges.includes("G8:J8")); assert.equal(dec.views[0].state, "frozen");
  assert.equal(copy.getWorksheet("JAN 2027")!.getCell("B10").value, null);
  const parsed = await parseFgWorkbook(await exported.xlsx.writeBuffer(), "tracking.xlsx", 2026);
  assert.equal(parsed.length, 1); assert.equal(parsed[0].rows.length, 2); assert.equal(parsed[0].rows[1].cells[4], "Duplicate batch kept separately");
});

test("Microbiology tests default to dash and require a Celsis result", () => {
  const fresh = applyFgChanges(batch(), person("sabrina"), { 0: "NEW-BATCH", 4: "New product" }, "", true);
  assert.deepEqual(fresh.slice(5,9), ["-", "-", "-", "-"]);
  assert.deepEqual(fgNewCells().slice(5,9), fresh.slice(5,9));
  for (const pending of ["", "-", "—", null]) {
    const row = batch(); row.cells[5] = pending;
    for (const test of fgMicroTestColumns) assert.throws(() => applyFgChanges(row, person("sabrina"), { [test]: "Pass" }, "Test result"), /Choose a Celsis result/);
  }
  for (const result of ["Pass", "Fail", "NA"]) {
    const next = applyFgChanges(batch(), person("sabrina"), { 8: "NA", 7: "Fail", 6: "Pass", 5: result }, "Testing completed");
    assert.deepEqual(next.slice(5,9), [result, "Pass", "Fail", "NA"]);
  }
  assert.throws(() => applyFgChanges(batch(), person("sabrina"), { 0: "NEW", 4: "Product", 6: "Pass" }, "", true), /Choose a Celsis result/);
});
test("Clearing Celsis resets dependent tests and preserves release safeguards", () => {
  const row = batch(); row.cells.splice(5,4,"Pass","Pass","NA","Fail");
  const next = applyFgChanges(row, person("sabrina"), { 5: "-" }, "Reset testing");
  assert.deepEqual(next.slice(5,9), ["-", "-", "-", "-"]);
  assert.deepEqual(row.cells.slice(5,9), ["Pass", "Pass", "NA", "Fail"]);
  row.cells[14] = "Y";
  assert.throws(() => applyFgChanges(row, person("sabrina"), { 5: "-" }, "Reset testing"), /reopened/);
  assert.deepEqual(applyFgChanges(row, person("kj"), { 5: "-", 14: "N" }, "Reopen and reset").slice(5,9), ["-", "-", "-", "-"]);
  row.cells[5] = "";
  assert.throws(() => applyFgChanges(row, person("sabrina"), { 5: "-" }, "Reset legacy testing"), /reopened/);
  assert.equal(applyFgChanges(row, person("ira"), { 16: "ND" }, "Warehouse update")[6], "Pass");
});
