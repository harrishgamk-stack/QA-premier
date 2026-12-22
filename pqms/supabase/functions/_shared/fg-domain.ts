import type { Actor } from "./model.ts";
import { fgCanEdit, fgNewCells, type FgCell, type FgRow } from "./fg-model.ts";
import { fgCanEditResult, fgIsResultColumn } from "./fg-result-routing.ts";

export function validFgMonth(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || Number(value.slice(0, 4)) < 2000 || Number(value.slice(0, 4)) > 2199) throw new Error("Choose a valid year and month.");
  return value;
}
export function fgMonthsBetween(from: string, to: string) {
  validFgMonth(from); validFgMonth(to);
  if (from > to) throw new Error("From month must be before or equal to To month.");
  const result: string[] = [];
  let year = Number(from.slice(0, 4)), month = Number(from.slice(5));
  while (`${year}-${String(month).padStart(2, "0")}` <= to) {
    result.push(`${year}-${String(month).padStart(2, "0")}`);
    if (result.length > 120) throw new Error("Download up to 120 months at a time.");
    if (++month === 13) { year++; month = 1; }
  }
  return result;
}
export function validateFgCell(value: unknown): FgCell {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.length <= 5000) return value;
  if (typeof value === "object" && value && Object.keys(value).length === 1 && "date" in value && typeof value.date === "string" && value.date.length <= 30 && !Number.isNaN(Date.parse(value.date))) return { date: value.date };
  throw new Error("A tracking cell contains an invalid value.");
}
export function validateFgCells(cells: unknown): FgCell[] {
  if (!Array.isArray(cells) || cells.length !== 19) throw new Error("A tracking row must contain the original 19 columns (B–T).");
  return cells.map(validateFgCell);
}
export function applyFgChanges(row: FgRow, actor: Actor, changes: unknown, reason: unknown, creating = false, editOtherResults = false): FgCell[] {
  if (!actor.finishedGoods || !changes || typeof changes !== "object" || Array.isArray(changes)) throw new Error("Your account has no tracking edit access.");
  if (!creating && (typeof reason !== "string" || !reason.trim() || reason.length > 2000)) throw new Error("Enter a reason for this change.");
  if (typeof editOtherResults !== "boolean") throw new Error("Choose a valid Edit others too setting.");
  const next = creating ? fgNewCells() : [...row.cells];
  const entries = Object.entries(changes);
  if (!entries.length) throw new Error("There are no changes to save.");
  for (const [key, value] of entries) {
    if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > 18 || !fgCanEdit(actor, Number(key))) throw new Error("This column belongs to another department or QA section.");
    const column = Number(key);
    if (column === 15) throw new Error("Approved By is recorded from the signed-in releasing account.");
    next[column] = validateFgCell(value);
    if (column >= 10 && column <= 14 && !["", "Y", "N", "NA"].includes(String(next[column] ?? ""))) throw new Error("Approval fields accept Y, N or NA.");
    if (column === 16 && !["", "D", "ND", "P"].includes(String(next[column] ?? ""))) throw new Error("Warehouse status accepts D, ND or P.");
  }
  const baseline = creating ? fgNewCells() : row.cells;
  for (const [key] of entries) {
    const column = Number(key);
    if (fgIsResultColumn(column) && JSON.stringify(next[column]) !== JSON.stringify(baseline[column]) && !fgCanEditResult(actor, column, next[4], editOtherResults)) throw new Error("Tick Edit others too to change results outside this product's assigned test.");
  }
  const upstreamChanged = next.some((value, column) => column < 14 && JSON.stringify(value) !== JSON.stringify(row.cells[column]));
  if (String(row.cells[14]).trim().replace(/\.$/, "").toUpperCase() === "Y" && upstreamChanged && next[14] === row.cells[14]) throw new Error("QA release must be reopened before changing approved batch details or checks.");
  if (entries.some(([key]) => key === "14")) next[15] = next[14] === "Y" ? actor.name : "";
  if (next[16] === "D" && entries.some(([key]) => key === "16") && String(next[14]).trim().replace(/\.$/, "").toUpperCase() !== "Y") throw new Error("QA release is required before warehouse dispatch.");
  const hasBatch = (typeof next[0] === "string" && !!next[0].trim()) || (typeof next[0] === "number" && Number.isFinite(next[0]));
  if ((creating || entries.some(([key]) => key === "0")) && !hasBatch) throw new Error("Batch No is required.");
  if ((creating || entries.some(([key]) => key === "4")) && (typeof next[4] !== "string" || !next[4].trim())) throw new Error("Product is required.");
  return next;
}
