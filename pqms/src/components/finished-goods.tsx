"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Download, Eye, LockKeyhole, Plus, RefreshCw, Search, ShieldCheck, Upload, Users } from "lucide-react";
import type { Actor } from "@/lib/model";
import { fgCanDelete, fgCanEdit, fgCellText, fgCelsisPending, fgColumns, fgIntakeFieldColumns, fgNewCells, fgSections, type FgAudit, type FgCell, type FgDeletionActivity, type FgMonth, type FgRow, type FgStaff } from "@/lib/fg-model";
import { fgMonthsBetween } from "@/lib/fg-domain";
import { fgExportRows, fgRequest, fgTrackingListRows } from "@/lib/fg-repository";
import { fgFilterTrackingRows, validateFgDateRange, type FgDateRange } from "@/lib/fg-list";
import { createFgWorkbook, parseFgWorkbook, type FgImportedMonth } from "@/lib/fg-workbook";
import { isLive } from "@/lib/repository";
import { Badge, Button, Empty, Field, Modal } from "./ui";
import { RecordDeletion } from './record-deletion';
import { FgProductInput } from './fg-product-input';
import { fgProductNames } from '@/lib/fg-products';
import { fgEditorGroups } from '@/lib/fg-editor-layout';
import { fgCanEditResult, fgHasOtherResultChanges, fgIsResultColumn, fgResultRoute } from '@/lib/fg-result-routing';

const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const message = (reason: unknown) => reason instanceof Error ? reason.message : "The operation could not be completed.";
type Notify = (message: string, error?: boolean) => void;
const trackingColumns = fgEditorGroups.flatMap(section => section.columns);
const deletionMessage = (entry: FgDeletionActivity) => `${entry.actor_name} ${entry.action === 'Record deleted' ? 'deleted' : 'restored'} batch ${fgCellText(entry.before_cells?.[0]) || 'Unnamed batch'}`;

export function FinishedGoodsPage({ actor, notify }: { actor: Actor; notify: Notify }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [deleted,setDeleted]=useState(false),[deleting,setDeleting]=useState<FgRow|null>(null);
  const [deletionActivity, setDeletionActivity] = useState<FgDeletionActivity[]>([]), [activityError, setActivityError] = useState('');
  const latestActivity = useRef<string | null>(null);
  const [months, setMonths] = useState<FgMonth[]>([]), [allRows, setAllRows] = useState<FgRow[]>([]);
  const [dateFrom,setDateFrom]=useState(""),[dateTo,setDateTo]=useState(""),[dateRange,setDateRange]=useState<FgDateRange|null>(null),[dateError,setDateError]=useState("");
  const acrossMonths=!!dateRange;
  const [staff, setStaff] = useState<FgStaff[]>([]);
  const [page, setPage] = useState(1), [search, setSearch] = useState(""), [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<FgRow | "new" | null>(null), [downloading, setDownloading] = useState(false), [exportOpen, setExportOpen] = useState(false);
  const [from, setFrom] = useState(month), [to, setTo] = useState(month), [importOpen, setImportOpen] = useState(false), [staffOpen, setStaffOpen] = useState(false);
  useEffect(() => { const timer = setTimeout(() => { setQuery(search); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    let active = true; setLoading(true); setError("");setAllRows([]);
    fgTrackingListRows(actor,month,acrossMonths,deleted).then((data) => { if (active) setAllRows(data); }).catch((reason) => { if (active) setError(message(reason)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [actor, month, acrossMonths, revision,deleted]);
  const filteredRows=useMemo(()=>fgFilterTrackingRows(allRows,month,dateRange,query),[allRows,month,dateRange,query]);
  const count=filteredRows.length,rows=filteredRows.slice((page-1)*50,page*50);
  useEffect(()=>{setPage(current=>Math.min(current,Math.max(1,Math.ceil(count/50))));},[count]);
  useEffect(() => {
    let active = true;
    fgRequest<{ months: FgMonth[] }>(actor, "months").then((data) => { if (active) setMonths(data.months); }).catch((reason) => { if (active) setError(message(reason)); });
    fgRequest<{ staff: FgStaff[] }>(actor, "staff").then((data) => { if (active) setStaff(data.staff); }).catch((reason) => { if (active) setError(message(reason)); });
    return () => { active = false; };
  }, [actor, revision]);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => { latestActivity.current = null; setDeletionActivity([]); }, [actor]);
  useEffect(() => {
    let active = true;
    const load = async (syncRows = false) => {
      try {
        const { events } = await fgRequest<{ events: FgDeletionActivity[] }>(actor, 'deletion-activity');
        if (!active) return;
        const newest = events[0]?.id || '';
        if (latestActivity.current !== null && newest && newest !== latestActivity.current) {
          notify(deletionMessage(events[0]));
          if (syncRows) refresh();
        }
        latestActivity.current = newest; setDeletionActivity(events); setActivityError('');
      } catch { if (active) setActivityError('Deletion activity is unavailable. Refresh the tracking list to retry.'); }
    };
    void load();
    const timer = setInterval(() => { void load(true); }, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [actor, revision, notify, refresh]);
  const clearDates=()=>{setDateFrom("");setDateTo("");setDateRange(null);setDateError("");setPage(1);};
  const chooseMonth = (value: string) => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) { setMonth(value); clearDates(); } };
  const stepMonth = (step: number) => { const date = new Date(`${month}-01T00:00:00Z`); date.setUTCMonth(date.getUTCMonth() + step); chooseMonth(date.toISOString().slice(0, 7)); };
  const editable = fgSections.filter((section) => actor.finishedGoods?.sections.includes(section.id));
  return <div className="fg-page">
    <div className="page-heading fg-heading"><div><div className="eyebrow">FINISHED GOODS</div><h1>Approval tracking list</h1><p>Monthly batch testing, QA approval and warehouse tracking.</p></div>
      <div className="actions fg-actions"><Button size="sm" onClick={() => setStaffOpen(true)}><Users size={16} />Staff access</Button>
        {actor.role === "Administrator" && <Button size="sm" onClick={() => setImportOpen(true)}><Upload size={16} />Import Excel</Button>}
        <Button size="sm" onClick={() => { setFrom(month); setTo(month); setExportOpen(true); }}><Download size={16} />Download Excel</Button>
        {fgCanEdit(actor, 0) && <Button variant="primary" size="sm" onClick={() => setEditor("new")}><Plus size={16} />Add batch</Button>}
      </div>
    </div>
    {(deletionActivity.length > 0 || activityError) && <details className="fg-deletion-activity"><summary>{deletionActivity.length ? `Deletion activity · ${deletionMessage(deletionActivity[0])}` : 'Deletion activity'}</summary>{activityError && <p role="status">{activityError}</p>}<ul>{deletionActivity.map(entry => <li key={entry.id}><strong>{deletionMessage(entry)}</strong><small>{new Date(entry.created_at).toLocaleString('en-MY')} · {monthLabel(entry.month)} · {fgCellText(entry.before_cells?.[4])}</small><p>{entry.reason}</p></li>)}</ul></details>}
    <section className="panel fg-panel">
      <div className="fg-toolbar"><div className="fg-month-nav"><Button size="sm" aria-label="Previous month" onClick={() => stepMonth(-1)}><ChevronLeft size={16} /></Button><CalendarDays size={17} /><input aria-label="Tracking month" type="month" min="2000-01" max="2199-12" value={month} onChange={(event) => chooseMonth(event.target.value)} /><Button size="sm" aria-label="Next month" onClick={() => stepMonth(1)}><ChevronRight size={16} /></Button></div>
        {fgCanDelete(actor)&&<select aria-label="Tracking list" value={deleted?"deleted":"active"} onChange={event=>{setDeleted(event.target.value==="deleted");setPage(1);}}><option value="active">Active</option><option value="deleted">Deleted</option></select>}<label className="fg-search"><Search size={16} /><input aria-label="Search finished goods" placeholder="Search batch or product…" value={search} onChange={(event) => setSearch(event.target.value)} /></label><Button size="sm" onClick={refresh} disabled={loading} aria-label="Refresh tracking list"><RefreshCw size={16} /></Button>
      </div>
      <form className="fg-date-filter" onSubmit={event=>{event.preventDefault();try{setDateRange({...validateFgDateRange({from:dateFrom,to:dateTo})});setDateError("");setPage(1);}catch(reason){setDateError(message(reason));}}}>
        <label>Testing date from<input aria-label="Testing date from" type="date" min="2000-01-01" max="2199-12-31" required value={dateFrom} onChange={event=>setDateFrom(event.target.value)}/></label>
        <label>Testing date to<input aria-label="Testing date to" type="date" min={dateFrom||"2000-01-01"} max="2199-12-31" required value={dateTo} onChange={event=>setDateTo(event.target.value)}/></label>
        <Button size="sm" disabled={loading}><Search size={14}/>Search dates</Button><Button type="button" size="sm" disabled={!dateFrom&&!dateTo&&!dateRange} onClick={clearDates}>Clear dates</Button>
        <span>Search dates across all monthly lists. Latest testing dates appear on page 1; undated batches appear last.</span>
      </form>
      {dateError&&<div className="callout danger" role="alert">{dateError}</div>}
      <div className="fg-context"><span><strong>{dateRange?`${dateRange.from.split("-").reverse().join("/")} to ${dateRange.to.split("-").reverse().join("/")}`:monthLabel(month)}</strong> · {count.toLocaleString()} {query||dateRange ? "matching " : ""}{deleted?"deleted batches":"batches"} · Latest testing date first</span><span>{editable.length ? `You can edit: ${editable.map((section) => section.label).join(", ")}` : "Read-only access"}</span></div>
      <div className="fg-cutoff">Micro sample cut-off: 3pm. Samples received after 3pm are tested on the next working day.</div>
      {error ? <div className="callout danger" role="alert">{error}<Button size="sm" onClick={refresh}>Retry</Button></div> : loading ? <div className="fg-loading" role="status">Loading {dateRange?"date range":"monthly tracking list"}…</div> : !rows.length ? <Empty title={deleted?"No deleted batches":query||dateRange ? "No matching batches" : "No batches in this month"} description={query||dateRange ? "Try another date range, batch number or product name." : "Choose any month, including next year. New batches are saved in that month's list."} /> : <div className="fg-grid-scroll">
        <table className="fg-table"><thead><tr className="fg-owner-row">{fgEditorGroups.map((section) => <th key={section.id} colSpan={section.columns.length} className={`fg-band-${section.tone}`}><strong>{section.label}</strong><span>{staff.length ? staff.filter(person => person.active && person.sections.includes(section.id)).map(person => person.name).join(", ") || "No editors assigned" : section.owners}</span></th>)}</tr>
          <tr>{trackingColumns.map(column => <th key={column} className={column === 0 ? "fg-batch-column" : ""}>{fgColumns[column]}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>{trackingColumns.map((index) => { const value = row.cells[index]; return <td key={index} className={`${index === 0 ? "fg-batch-column" : ""} ${index === 4 ? "fg-product-column" : ""}`}>
            {index === 0 ? <div><button className="fg-open-row" onClick={() => setEditor(row)} aria-label={`View batch ${fgCellText(value)}`}><strong>{fgCellText(value) || "Unnamed batch"}</strong><Eye size={13} /></button>{deleted && <small className="fg-deleted-by">Deleted by {row.deleted_by_name || 'staff recorded in change history'}<br />{row.deleted_at && new Date(row.deleted_at).toLocaleString('en-MY')}</small>}{fgCanDelete(actor)&&<Button size="sm" variant={deleted?"secondary":"danger"} onClick={()=>setDeleting(row)} aria-label={`${deleted?"Restore":"Delete"} batch ${fgCellText(value)}`}>{deleted?"Restore":"Delete"}</Button>}</div> : [5, 6, 7, 8, 10, 11, 12, 13, 14, 16].includes(index) && fgCellText(value) ? <span className={`fg-value ${/^(Y\.?|Pass|D)$/i.test(fgCellText(value)) ? "fg-value-positive" : /^(N|Fail)$/i.test(fgCellText(value)) ? "fg-value-negative" : ""}`}>{fgCellText(value)}</span> : fgCellText(value) || <span className="fg-blank">—</span>}
          </td>; })}</tr>)}</tbody></table>
      </div>}
      <div className="fg-pagination"><span>{count ? `${(page - 1) * 50 + 1}–${Math.min(page * 50, count)} of ${count.toLocaleString()}` : "0 batches"}</span><div className="actions"><Button size="sm" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} of {Math.max(1, Math.ceil(count / 50))}</span><Button size="sm" disabled={page * 50 >= count || loading} onClick={() => setPage(page + 1)}>Next</Button></div></div>
    </section>
    {deleting&&<RecordDeletion label={`${monthLabel(deleting.month)} · Batch ${fgCellText(deleting.cells[0])||'Unnamed batch'} · ${fgCellText(deleting.cells[4])}`} restore={!!deleting.deleted_at} close={()=>setDeleting(null)} submit={async reason=>{const restore=!!deleting.deleted_at;await fgRequest(actor,restore?'restore':'delete',{}, {id:deleting.id,expectedVersion:deleting.version,reason});setDeleting(null);refresh();notify(restore?'Tracking record restored.':'Tracking record moved to Deleted.');}}/>}
    {editor && <FgEditor key={editor === "new" ? `new-${month}` : `${editor.id}-${editor.version}`} row={editor === "new" ? undefined : editor} month={editor==="new"?month:editor.month} actor={actor} close={() => setEditor(null)} saved={() => { setEditor(null); refresh(); notify("Finished Goods tracking saved."); }} />}
    <Modal open={exportOpen} onOpenChange={(open) => { if (!downloading) setExportOpen(open); }} title="Download approval tracking list" description="Choose an inclusive month range. Each month is a separate Excel worksheet in the original layout.">
      <div className="fg-form-grid"><Field label="From month"><input type="month" value={from} onChange={(event) => setFrom(event.target.value)} required /></Field><Field label="To month"><input type="month" value={to} min={from} onChange={(event) => setTo(event.target.value)} required /></Field></div>
      <p className="fg-note">The download keeps the workbook's columns, coloured headers, merged cells and monthly sheets. Empty months are included as blank tracking lists.</p>
      <div className="modal-actions"><Button disabled={downloading} variant="primary" onClick={async () => {
        setDownloading(true);
        try {
          fgMonthsBetween(from, to);
          const response = await fetch("/templates/finished-goods-blank.xlsx"); if (!response.ok) throw new Error("The Excel template is unavailable.");
          const workbook = await createFgWorkbook(await fgExportRows(actor, from, to), from, to, months, await response.arrayBuffer());
          const url = URL.createObjectURL(new Blob([new Uint8Array(await workbook.xlsx.writeBuffer())], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
          const link = document.createElement("a"); link.href = url; link.download = `FINISHED_GOOD_APPROVAL_TRACKING_${from}_TO_${to}.xlsx`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
          setExportOpen(false); notify("Monthly Excel tracking list downloaded.");
        } catch (reason) { notify(message(reason), true); } finally { setDownloading(false); }
      }}><Download size={16} />{downloading ? "Preparing Excel…" : "Download selected months"}</Button></div>
    </Modal>
    <FgImport open={importOpen} close={() => setImportOpen(false)} actor={actor} imported={() => { refresh(); notify("Monthly workbook records imported."); }} />
    {staffOpen && <FgStaffAccess actor={actor} close={() => setStaffOpen(false)} notify={notify} />}
  </div>;
}

function FgEditor({ row, month, actor, close, saved }: { row?: FgRow; month: string; actor: Actor; close: () => void; saved: () => void }) {
  const isDeleted = !!row?.deleted_at;
  const [cells, setCells] = useState<FgCell[]>(row?.cells || fgNewCells()), [changes, setChanges] = useState<Record<string, FgCell>>({});
  const [editOthers, setEditOthers] = useState(false);
  const route = fgResultRoute(cells[4]), needsOtherResults = !editOthers && fgHasOtherResultChanges(changes, cells[4]);
  const [reason, setReason] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [audit, setAudit] = useState<FgAudit[]>([]);
  const [microResultChanged, setMicroResultChanged] = useState(false), [otherReason, setOtherReason] = useState(false);
  const [products, setProducts] = useState<string[]>([]), [productsLoading, setProductsLoading] = useState(true), [productsError, setProductsError] = useState("");
  useEffect(() => {
    let active = true;
    fgRequest<{ products: string[] }>(actor, "products").then(data => { if (active) setProducts(fgProductNames(data.products)); }).catch(() => { if (active) setProductsError("Saved products are unavailable. You can still type a product name."); }).finally(() => { if (active) setProductsLoading(false); });
    return () => { active = false; };
  }, [actor]);
  useEffect(() => { if (row) fgRequest<{ audit: FgAudit[] }>(actor, "audit", { id: row.id }).then((data) => setAudit(data.audit)).catch((reason) => setError(message(reason))); }, [actor, row]);
  const edit = (column: number, value: FgCell) => {
    setCells(previous => previous.map((old, index) => index === column ? value : old));
    setChanges(previous => {
      const next = { ...previous }, baseline = row?.cells || fgNewCells();
      if (JSON.stringify(value) === JSON.stringify(baseline[column])) delete next[column];
      else next[column] = value;
      return next;
    });
  };
  const renderField = (column: number) => {
    const label = fgColumns[column], value = cells[column];
    const allowed = !isDeleted && (fgIsResultColumn(column) ? fgCanEditResult(actor, column, cells[4], editOthers) : fgCanEdit(actor, column) && column !== 15);
    if (column === 4) return <FgProductInput key={column} value={fgCellText(value)} products={products} onChange={value => edit(column, value)} readOnly={!allowed} disabled={busy} required={!row} loading={productsLoading} error={productsError} />;
    const options = column >= 10 && column <= 14 ? ["", "Y", "N", "NA"] : column === 16 ? ["", "D", "ND", "P"] : column >= 5 && column <= 8 ? ["-", "Pass", "Fail", "NA"] : null;
    const text = options && column >= 5 && column <= 8 && fgCelsisPending(value) ? "-" : fgCellText(value);
    const isDate = [3, 9, 17].includes(column) && (value === "" || value === null || typeof value === "object");
    return <Field key={column} label={label}>{column === 15 ? <input readOnly value={changes["14"] === "Y" ? actor.name : "14" in changes ? "" : fgCellText(value)} placeholder="Recorded when QA releases this batch" /> : options ? <select aria-label={label} value={text} disabled={!allowed || busy} onChange={(event) => edit(column, event.target.value)}>{!options.includes(text) && <option value={text}>{text}</option>}{options.map((option) => <option key={option} value={option}>{option || "—"}</option>)}</select> : <input type={isDate ? "date" : "text"} value={isDate && value && typeof value === "object" ? value.date.slice(0, 10) : fgCellText(value)} readOnly={!allowed} disabled={busy} required={!row && [0, 4].includes(column)} onChange={(event) => edit(column, isDate && event.target.value ? { date: `${event.target.value}T00:00:00.000Z` } : event.target.value)} />}</Field>;
  };
  return <Modal open onOpenChange={(open) => { if (!open && !busy) close(); }} title={row ? `Batch ${fgCellText(row.cells[0])}` : "Add finished goods batch"} description={`${monthLabel(month)} · Only your assigned sections can be changed.`} wide>
    {isDeleted && <p className="callout">Deleted by {row.deleted_by_name || 'staff recorded in change history'} on {new Date(row.deleted_at!).toLocaleString('en-MY')}. Restore this batch from the Deleted list before editing. The change history records the reason.</p>}
    <form onSubmit={async (event) => {
      event.preventDefault(); if (busy || isDeleted) return;
      if (needsOtherResults) { setError('Tick Edit others too to save the other result changes, or revert them.'); return; }
      if (row && !microResultChanged && !otherReason) { setError('Choose a reason for change.'); return; }
      if (row && otherReason && !reason.trim()) { setError('Enter a reason for Others.'); return; }
      const changeReason = [microResultChanged ? 'Micro result changed' : '', otherReason ? `Others: ${reason.trim()}` : ''].filter(Boolean).join('; ');
      setBusy(true); setError("");
      try { await fgRequest(actor, row ? "update" : "create", {}, { id: row?.id, month, expectedVersion: row?.version, changes, reason: changeReason, editOtherResults: editOthers }); saved(); } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
    }}>
      {fgEditorGroups.map((section) => <section key={section.id} className="fg-editor-section"><div className={`fg-section-title fg-band-${section.tone}`}><div><strong>{section.label}</strong><small>{section.owners}</small></div>{!section.columns.some(column => fgCanEdit(actor, column)) && <LockKeyhole size={16} />}</div>
        <div className="fg-form-grid">{section.id === "intake" ? fgIntakeFieldColumns.map((columns, index) => <div key={index} className="fg-field-column">{index === 1 && !isDeleted && fgCanEdit(actor, 5) && <div className="fg-result-controls"><label className="fg-other-results"><input type="checkbox" checked={editOthers} disabled={busy} onChange={event => setEditOthers(event.target.checked)} />Edit others too</label><p className="fg-note" role="status">{route.status === 'matched' ? `${route.label} is selected for this product.` : route.status === 'ambiguous' ? 'Multiple test groups match. Tick Edit others too to choose the results.' : 'Enter a product name, or tick Edit others too to choose the results.'}</p>{needsOtherResults && <p className="fg-result-warning" role="alert">Other result changes are still in this draft. Tick Edit others too to save them, or revert them.</p>}</div>}{columns.map(renderField)}</div>) : section.columns.map(renderField)}</div></section>)}
      {row?.source_name && <p className="fg-note">Imported from {row.source_name}, row {row.source_row}. Historical “Approved By” entries are retained as recorded in Excel.</p>}
      {row && !isDeleted && actor.finishedGoods && <fieldset className="fg-change-reason" disabled={busy}><legend>Reason for change</legend><div className="fg-reason-options"><label><input type="checkbox" checked={microResultChanged} onChange={event => setMicroResultChanged(event.target.checked)} />Micro result changed</label><label><input type="checkbox" checked={otherReason} onChange={event => setOtherReason(event.target.checked)} />Others</label></div>{otherReason && <Field label="Reason for Others"><textarea value={reason} maxLength={1950} onChange={event => setReason(event.target.value)} required rows={2} /></Field>}</fieldset>}
      {error && <div className="callout danger" role="alert">{error}</div>}
      <div className="modal-actions"><Button type="button" disabled={busy} onClick={close}>Close</Button>{!isDeleted && actor.finishedGoods && <Button variant="primary" disabled={busy || !Object.keys(changes).length}>{busy ? "Saving…" : "Save tracking row"}</Button>}</div>
    </form>
    {row && <section className="fg-history"><h3>Change history</h3>{audit.length ? audit.map((entry) => <div key={entry.id}><strong>{entry.actor_name}</strong> · {entry.action}<small>{new Date(entry.created_at).toLocaleString("en-MY")} · {entry.reason}</small>{entry.before_cells && entry.after_cells && <p>{fgColumns.filter((_, index) => JSON.stringify(entry.before_cells?.[index]) !== JSON.stringify(entry.after_cells?.[index])).join(", ")}</p>}</div>) : <p>Workbook source details are preserved above. Changes made here will appear in this history.</p>}</section>}
  </Modal>;
}

function FgImport({ open, close, actor, imported }: { open: boolean; close: () => void; actor: Actor; imported: () => void }) {
  const [file, setFile] = useState<File>(), [year, setYear] = useState(String(new Date().getFullYear())), [parsed, setParsed] = useState<FgImportedMonth[]>([]);
  const [error, setError] = useState(""), [progress, setProgress] = useState(""), [busy, setBusy] = useState(false);
  const bytes = useRef<ArrayBuffer | null>(null);
  return <Modal open={open} onOpenChange={(value) => { if (!value && !busy) close(); }} title="Import monthly tracking workbook" description="Administrator import preserves every source row, including repeated batch numbers.">
    <Field label="Excel workbook"><input type="file" accept=".xlsx" disabled={busy} onChange={(event) => { const selected = event.target.files?.[0]; setFile(selected); setParsed([]); setError(""); if (selected?.name.match(/\b20\d{2}\b/)) setYear(selected.name.match(/\b20\d{2}\b/)![0]); }} /></Field>
    <Field label="Workbook year"><input type="number" min={2000} max={2199} value={year} disabled={busy} onChange={(event) => { setYear(event.target.value); setParsed([]); }} /></Field>
    <Button disabled={!file || busy || !isLive} onClick={async () => { setBusy(true); setError(""); setProgress("Inspecting workbook…"); try { if (file!.size > 20 * 1024 * 1024) throw new Error("Choose a workbook up to 20 MB."); bytes.current = await file!.arrayBuffer(); setParsed(await parseFgWorkbook(bytes.current, file!.name, Number(year))); setProgress(""); } catch (reason) { setError(message(reason)); setProgress(""); } finally { setBusy(false); } }}>Inspect workbook</Button>
    {parsed.length > 0 && <div className="fg-import-preview">{parsed.map((item) => <div key={item.month}><strong>{monthLabel(item.month)}</strong><span>{item.rows.length.toLocaleString()} rows</span></div>)}<p>Previously imported rows from the same file are skipped. A different file cannot overwrite an existing month.</p></div>}
    {progress && <p role="status" className="fg-note">{progress}</p>}{error && <div className="callout danger" role="alert">{error}</div>}
    <div className="modal-actions"><Button onClick={close} disabled={busy}>Close</Button><Button variant="primary" disabled={!parsed.length || busy} onClick={async () => {
      setBusy(true); setError("");
      try {
        const digest = await crypto.subtle.digest("SHA-256", bytes.current!); const hash = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
        for (const item of parsed) for (let offset = 0; offset < item.rows.length; offset += 250) { setProgress(`Importing ${monthLabel(item.month)} · ${Math.min(offset + 250, item.rows.length)} / ${item.rows.length}`); await fgRequest(actor, "import", {}, { month: item.month, rows: item.rows.slice(offset, offset + 250), hash, name: file!.name, templateKey: item.templateKey, total: item.rows.length }); }
        setProgress(""); setParsed([]); imported(); close();
      } catch (reason) { setError(message(reason)); setProgress("You can retry the same file to resume safely."); } finally { setBusy(false); }
    }}>{busy ? "Working…" : "Import selected workbook"}</Button></div>
  </Modal>;
}

function FgStaffAccess({ actor, close, notify }: { actor: Actor; close: () => void; notify: Notify }) {
  const [staff, setStaff] = useState<FgStaff[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [link, setLink] = useState<{ email: string; setupUrl: string }>();
  const load = useCallback(async () => { const data = await fgRequest<{ staff: FgStaff[] }>(actor, "staff"); setStaff(data.staff); }, [actor]);
  useEffect(() => { load().catch((reason) => setError(message(reason))); }, [load]);
  return <><Modal open onOpenChange={(open) => { if (!open && !busy) close(); }} title="Finished Goods staff access" description="Each person signs in with their own department account. Access follows the workbook ownership bands." wide>
    {error && <div className="callout danger" role="alert">{error}</div>}
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Name / account</th><th>Department</th><th>Editable sections</th><th>Sign-in</th></tr></thead><tbody>{staff.map((person) => <tr key={person.staff_id}><td><strong>{person.name}</strong><small className="fg-account-email">{person.email}</small></td><td><Badge tone={person.department === "QA" ? "blue" : "green"}>{person.department}</Badge></td><td>{fgSections.filter((section) => person.sections.includes(section.id)).map((section) => section.label).join(", ")}</td><td>{actor.role === "Administrator" && isLive ? <Button size="sm" disabled={busy} onClick={async () => { setBusy(true); setError(""); try { setLink(await fgRequest(actor, "staff-setup", {}, { staffId: person.staff_id })); await load(); } catch (reason) { setError(message(reason)); } finally { setBusy(false); } }}>Prepare sign-in</Button> : person.account_ready ? "Ready" : "Administrator setup"}</td></tr>)}</tbody></table></div>
    <p className="fg-note"><ShieldCheck size={15} /> Current assignments are shown above. Access managers can change roles and sections in User access. Approved By is recorded from the releasing account.</p>
    {actor.role === "Administrator" && isLive && staff.some((person) => !person.account_ready) && <div className="modal-actions"><Button variant="primary" disabled={busy} onClick={async () => { setBusy(true); setError(""); try { const data = await fgRequest<{ provisioned: number }>(actor, "provision-all", {}, {}); await load(); notify(`${data.provisioned} department accounts are ready for password setup.`); } catch (reason) { setError(message(reason)); } finally { setBusy(false); } }}>{busy ? "Creating accounts…" : "Create missing staff accounts"}</Button></div>}
  </Modal><Modal open={!!link} onOpenChange={(open) => { if (!open) setLink(undefined); }} title="Private password setup link" description={`Give this link to ${link?.email || "the account owner"} so they can choose their own password.`}><input aria-label="Private setup link" readOnly value={link?.setupUrl || ""} /><div className="modal-actions"><Button onClick={() => setLink(undefined)}>Close</Button><Button variant="primary" onClick={async () => { try { await navigator.clipboard.writeText(link!.setupUrl); notify("Private setup link copied."); } catch { notify("Select and copy the setup link above.", true); } }}>Copy setup link</Button></div></Modal></>;
}
