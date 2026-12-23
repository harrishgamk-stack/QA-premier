import type { Actor } from "./model.ts";

export type FgSection = "intake" | "checks" | "release" | "warehouse";
export type FgCell = string | number | boolean | null | { date: string };
export interface FgStaff {
  staff_id: string;
  name: string;
  email: string;
  department: "QA" | "Warehouse";
  sections: FgSection[];
  user_id?: string | null;
  active: boolean;
  account_ready?: boolean;
}
export interface FgRow {
  id: string;
  month: string;
  sequence: number;
  cells: FgCell[];
  version: number;
  source_row?: number | null;
  source_name?: string | null;
  updated_at?: string;
  deleted_at?: string | null;
  deleted_by_name?: string | null;
}
export interface FgMonth {
  month: string;
  source_name?: string | null;
  template_key: string;
  count: number;
}
export interface FgAudit {
  id: string;
  row_id: string | null;
  month: string;
  actor_name: string;
  action: string;
  reason: string;
  created_at: string;
  before_cells: FgCell[] | null;
  after_cells: FgCell[] | null;
}
export const fgSections: { id: FgSection; label: string; owners: string; from: number; to: number; tone: string }[] = [
  { id: "intake", label: "Batch details & testing", owners: "QA · Sabrina, Dee & KJ", from: 0, to: 9, tone: "blue" },
  { id: "checks", label: "Approval checks", owners: "QA · Rapidah, Fatimah, Aireen, Masitah & KJ", from: 10, to: 13, tone: "purple" },
  { id: "release", label: "QA release", owners: "QA · Aireen, Masitah & KJ", from: 14, to: 15, tone: "blue" },
  { id: "warehouse", label: "Warehouse", owners: "Warehouse · Ira, Renuka & Dines", from: 16, to: 18, tone: "purple" },
];
export const fgColumns = [
  "Batch No", "Mixing Date / Time", "Filling Date / Time (Online)", "Testing Date", "Product",
  "Celsis (Pass/Fail)", "Total Plate Count (<100 cfu/ml)", "Rapid Test (<100 cfu/ml)",
  "Total Viable Count (IFF) (<500 cfu/ml)", "Micro Completion Date", "Online Approval (Y/N)",
  "PSI Approval (Y/N)", "Packaging Material Reconciliation (Y/N)", "Bulk (FG) Reconciliation (Y/N)",
  "Release Status (Y/N)", "Approved By", "Warehouse (D/ND/P)", "Delivery date", "Warehouse DO NO",
] as const;
export const fgStaffSeed: FgStaff[] = [
  ["sabrina", "Sabrina", "QA", ["intake"]], ["dee", "Dee", "QA", ["intake"]],
  ["kj", "KJ", "QA", ["intake", "checks", "release"]],
  ["rapidah", "Rapidah", "QA", ["checks"]], ["fatimah", "Fatimah", "QA", ["checks"]],
  ["aireen", "Aireen", "QA", ["checks", "release"]], ["masitah", "Masitah", "QA", ["checks", "release"]],
  ["ira", "Ira", "Warehouse", ["warehouse"]], ["renuka", "Renuka", "Warehouse", ["warehouse"]],
  ["dines", "Dines", "Warehouse", ["warehouse"]],
].map(([id, name, department, sections]) => ({ staff_id: String(id), name: String(name), email: `${id}@pc.my`, department: department as FgStaff["department"], sections: sections as FgSection[], active: true }));
export const fgMonthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export function fgCellText(value: FgCell | undefined): string {
  if (value == null) return "";
  if (typeof value === "object") {
    const date = new Date(value.date);
    return Number.isNaN(date.getTime()) ? value.date : date.toLocaleString("en-GB", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", ...(value.date.slice(11, 19) !== "00:00:00" ? { hour: "2-digit", minute: "2-digit" } : {}) });
  }
  return String(value);
}
export function fgCanEdit(actor: Actor, column: number) {
  if (actor.role === "Incoming Materials") return false;
  if (column === 1) return !!actor.finishedGoods?.sections.includes("checks");
  return fgSections.some((section) => column >= section.from && column <= section.to && actor.finishedGoods?.sections.includes(section.id));
}
export function fgCanDelete(actor: Actor) {
  return actor.role !== 'Incoming Materials' && (actor.role === 'Administrator' || !!actor.finishedGoods?.sections.some(section => ['intake', 'checks', 'release', 'warehouse'].includes(section)));
}

export type FgDeletionActivity = Pick<FgAudit, 'id' | 'row_id' | 'month' | 'actor_name' | 'action' | 'reason' | 'created_at' | 'before_cells'>;

export const fgIntakeFieldColumns = [[0, 2, 3, 9, 4], [5, 6, 7, 8]];
export const fgMicroTestColumns = [6, 7, 8] as const;
export function fgCelsisPending(value: FgCell | undefined) {
  return ["", "-", "—"].includes(fgCellText(value).trim());
}
export function fgNewCells(): FgCell[] {
  const cells: FgCell[] = Array(19).fill("");
  for (const column of [5, ...fgMicroTestColumns]) cells[column] = "-";
  return cells;
}
