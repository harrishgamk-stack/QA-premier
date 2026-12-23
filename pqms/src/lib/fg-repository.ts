import type { Actor } from "./model";
import { backendError, isLive, supabase } from "./repository";
import { applyFgChanges, validFgMonth } from "./fg-domain";
import { fgCanDelete, fgStaffSeed, type FgRow, type FgStaff, type FgMonth, type FgAudit } from "./fg-model";
import { fgProductNames } from './fg-products';
import { validateDeletionRequest } from './record-deletion';

const demoKey = "premier-fg-tracking-demo-v1";
type Demo = { rows: FgRow[]; audit: FgAudit[]; months: FgMonth[] };
function readDemo(): Demo {
  const raw = localStorage.getItem(demoKey);
  if (raw) return JSON.parse(raw);
  const month = new Date().toISOString().slice(0, 7);
  const rows: FgRow[] = Array.from({ length: 5 }, (_, index) => {
    const cells: FgRow["cells"] = Array(19).fill("");
    cells[0] = `DEMO-FG-${String(index + 1).padStart(3, "0")}`;
    cells[3] = { date: `${month}-01T00:00:00.000Z` };
    cells[4] = ["Demo liquid wash", "Demo shampoo", "Demo cleaning powder", "Demo hand soap", "Demo lotion"][index];
    if (index > 0) { cells[5] = index === 4 ? "Fail" : "Pass"; cells[6] = "Pass"; cells[7] = "NA"; cells[8] = "NA"; }
    if (index === 2 || index === 3) { for (let column = 10; column <= 14; column++) cells[column] = "Y"; cells[15] = "KJ (demo)"; }
    if (index === 3) { cells[16] = "D"; cells[17] = { date: `${month}-02T00:00:00.000Z` }; cells[18] = "DEMO-DO-001"; }
    if (index === 4) cells[14] = "N";
    return { id: `demo-fg-row-${index + 1}`, month, sequence: index + 1, cells, version: 1 };
  });
  const state = { months: [{ month, template_key: "DEC", count: rows.length }], rows, audit: [] };
  localStorage.setItem(demoKey, JSON.stringify(state));
  return state;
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
  else if (action === "products") value = { products: fgProductNames(state.rows.filter(row => !row.deleted_at).map(row => row.cells[4])) };
  else if (action === "months") value = { months: state.months.map((month) => ({ ...month, count: state.rows.filter((row) => row.month === month.month&&!row.deleted_at).length })) };
  else if (action === "audit") value = { audit: state.audit.filter((entry) => entry.row_id === parameters.id) };
  else if (action === "deletion-activity") value = { events: state.audit.filter(entry => ['Record deleted', 'Record restored'].includes(entry.action)).slice(0, 20) };
  else if (action === "list" || action === "export") {
    if(parameters.deleted==='true'&&!fgCanDelete(actor))throw new Error('Active approval tracking staff access is required.');
    const page = Number(parameters.page || 1), pageSize = action === "export" ? 1000 : 50;
    const rows = state.rows.filter(row=>!!row.deleted_at===(parameters.deleted==='true')).filter((row) => action === "export" ? row.month >= parameters.from && row.month <= parameters.to : row.month === parameters.month).filter((row) => !parameters.search || `${row.cells[0]} ${row.cells[4]}`.toLowerCase().includes(parameters.search.toLowerCase())).sort((a, b) => a.month.localeCompare(b.month) || a.sequence - b.sequence);
    value = { rows: rows.slice((page - 1) * pageSize, page * pageSize), count: rows.length, page, pageSize };
  } else if(action==='delete'||action==='restore') {
    if(!fgCanDelete(actor))throw new Error('Active approval tracking staff access is required.');
    // Demo identifiers are local; live requests use strict UUID validation on the server.
    const input=validateDeletionRequest({...body,id:'00000000-0000-4000-8000-000000000000'});
    const row=state.rows.find(row=>row.id===body?.id);
    if(!row||row.version!==input.expectedVersion||!!row.deleted_at===(action==='delete'))throw new Error('This batch changed. Refresh before trying again.');
    row.deleted_at=action==='delete'?new Date().toISOString():null;row.version++;
    row.deleted_by_name=action==='delete'?actor.name:null;
    state.audit.unshift({id:crypto.randomUUID(),row_id:row.id,month:row.month,actor_name:actor.name,action:action==='delete'?'Record deleted':'Record restored',reason:input.reason,created_at:new Date().toISOString(),before_cells:structuredClone(row.cells),after_cells:structuredClone(row.cells)});
    localStorage.setItem(demoKey,JSON.stringify(state));value={row};
  } else if (action === "create" || action === "update") {
    const input = body as { id?: string; month: string; expectedVersion?: number; changes: unknown; reason: string; editOtherResults?: boolean };
    validFgMonth(input.month);
    const row = action === "create" ? { id: crypto.randomUUID(), month: input.month, sequence: Math.max(0, ...state.rows.filter((r) => r.month === input.month).map((r) => r.sequence)) + 1, cells: Array(19).fill(""), version: 0 } as FgRow : state.rows.find((row) => row.id === input.id);
    if (!row || row.deleted_at || (action === "update" && row.version !== input.expectedVersion)) throw new Error("This batch changed. Refresh before trying again.");
    const before = [...row.cells];
    row.cells = applyFgChanges(row, actor, input.changes, input.reason, action === "create", input.editOtherResults ?? false); row.version++;
    if (action === "create") state.rows.push(row);
    if (!state.months.some((month) => month.month === row.month)) state.months.push({ month: row.month, template_key: "DEC", count: 0 });
    state.audit.unshift({ id: crypto.randomUUID(), row_id: row.id, month: row.month, actor_name: actor.name, action: action === "create" ? "Batch created" : "Batch updated", reason: input.reason || "New batch registered", created_at: new Date().toISOString(), before_cells: action === "create" ? null : before, after_cells: row.cells });
    localStorage.setItem(demoKey, JSON.stringify(state)); value = { row };
  } else throw new Error("Account provisioning and historical imports use the live Administrator workspace.");
  return value as T;
}
export async function fgExportRows(actor: Actor, from: string, to: string, deleted=false) {
  const rows: FgRow[] = [];
  let revision: number | undefined;
  for (let page = 1; ; page++) {
    const result = await fgRequest<{ rows: FgRow[]; count: number; revision?: number }>(actor, "export", { from, to, page: String(page),...(deleted?{deleted:'true'}:{}) });
    if (page === 1) revision = result.revision;
    else if (result.revision !== revision) throw new Error("Tracking changed during export. Please download again.");
    rows.push(...result.rows);
    if (rows.length >= result.count || !result.rows.length) return rows;
  }
}

// Read the complete authorized scope before sorting/filtering and paginating it.
// Date searches include every monthly list, including dates filed in another month.
export async function fgTrackingListRows(actor:Actor,month:string,acrossMonths:boolean,deleted=false):Promise<FgRow[]> {
  if(!acrossMonths)return fgExportRows(actor,month,month,deleted);
  const {months}=await fgRequest<{months:FgMonth[]}>(actor,"months");
  const available=[...new Set(months.map(item=>validFgMonth(item.month)))].sort();
  const rows:FgRow[]=[];
  for(let start=0;start<available.length;start+=4){
    const lists=await Promise.all(available.slice(start,start+4).map(value=>fgExportRows(actor,value,value,deleted)));
    for(const list of lists)rows.push(...list);
  }
  return rows;
}
