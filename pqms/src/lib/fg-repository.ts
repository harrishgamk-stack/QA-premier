import type { Actor } from "./model";
import { backendError, isLive, supabase } from "./repository";
import { applyFgChanges, validFgMonth } from "./fg-domain";
import { fgStaffSeed, type FgRow, type FgStaff, type FgMonth, type FgAudit } from "./fg-model";

const demoKey = "premier-fg-tracking-demo-v1";
type Demo = { rows: FgRow[]; audit: FgAudit[]; months: FgMonth[] };
function readDemo(): Demo {
  const raw = localStorage.getItem(demoKey);
  if (raw) return JSON.parse(raw);
  const month = new Date().toISOString().slice(0, 7);
  return { months: [{ month, template_key: "DEC", count: 0 }], rows: [], audit: [] };
}
export async function fgRequest<T>(actor: Actor, action: string, parameters: Record<string, string> = {}, body?: Record<string, unknown>): Promise<T> {
  if (isLive) {
    const query = new URLSearchParams({ module: "fg", action, ...parameters });
    const { data, error } = await supabase().functions.invoke(`pqms?${query}`, { method: body === undefined ? "GET" : "POST", ...(body === undefined ? {} : { body }) });
    if (error) throw new Error(await backendError(error));
    if (data?.error) throw new Error(data.error);
    return data;
  }
  const state = readDemo();
  let value: unknown;
  if (action === "staff") value = { staff: fgStaffSeed.map((person) => ({ ...person, account_ready: false })) as FgStaff[] };
  else if (action === "months") value = { months: state.months.map((month) => ({ ...month, count: state.rows.filter((row) => row.month === month.month).length })) };
  else if (action === "audit") value = { audit: state.audit.filter((entry) => entry.row_id === parameters.id) };
  else if (action === "list" || action === "export") {
    const page = Number(parameters.page || 1), pageSize = action === "export" ? 1000 : 50;
    const rows = state.rows.filter((row) => action === "export" ? row.month >= parameters.from && row.month <= parameters.to : row.month === parameters.month).filter((row) => !parameters.search || `${row.cells[0]} ${row.cells[4]}`.toLowerCase().includes(parameters.search.toLowerCase())).sort((a, b) => a.month.localeCompare(b.month) || a.sequence - b.sequence);
    value = { rows: rows.slice((page - 1) * pageSize, page * pageSize), count: rows.length, page, pageSize };
  } else if (action === "create" || action === "update") {
    const input = body as { id?: string; month: string; expectedVersion?: number; changes: unknown; reason: string };
    validFgMonth(input.month);
    const row = action === "create" ? { id: crypto.randomUUID(), month: input.month, sequence: Math.max(0, ...state.rows.filter((r) => r.month === input.month).map((r) => r.sequence)) + 1, cells: Array(19).fill(""), version: 0 } as FgRow : state.rows.find((row) => row.id === input.id);
    if (!row || (action === "update" && row.version !== input.expectedVersion)) throw new Error("This batch changed. Refresh before trying again.");
    const before = [...row.cells];
    row.cells = applyFgChanges(row, actor, input.changes, input.reason, action === "create"); row.version++;
    if (action === "create") state.rows.push(row);
    if (!state.months.some((month) => month.month === row.month)) state.months.push({ month: row.month, template_key: "DEC", count: 0 });
    state.audit.unshift({ id: crypto.randomUUID(), row_id: row.id, month: row.month, actor_name: actor.name, action: action === "create" ? "Batch created" : "Batch updated", reason: input.reason || "New batch registered", created_at: new Date().toISOString(), before_cells: action === "create" ? null : before, after_cells: row.cells });
    localStorage.setItem(demoKey, JSON.stringify(state)); value = { row };
  } else throw new Error("Account provisioning and historical imports use the live Administrator workspace.");
  return value as T;
}
export async function fgExportRows(actor: Actor, from: string, to: string) {
  const rows: FgRow[] = [];
  let revision: number | undefined;
  for (let page = 1; ; page++) {
    const result = await fgRequest<{ rows: FgRow[]; count: number; revision?: number }>(actor, "export", { from, to, page: String(page) });
    if (page === 1) revision = result.revision;
    else if (result.revision !== revision) throw new Error("Tracking changed during export. Please download again.");
    rows.push(...result.rows);
    if (rows.length >= result.count || !result.rows.length) return rows;
  }
}
