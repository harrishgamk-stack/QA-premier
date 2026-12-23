"use client";
import { useEffect, useState, type ReactNode } from "react";
import {
  Download,
  Plus,
  Printer,
  RefreshCw,
  Settings2,
  Upload,
} from "lucide-react";
import type { Actor } from "@/lib/model";
import { isLive } from "@/lib/repository";
import {
  rmCanManage,
  rmCanWrite,
  rmColumns,
  rmNewDraft,
  rmRecordCells,
  rmSelectMaterial,
  rmStatuses,
  rmToday,
  rmParseQuantity,
  rmNumberPrefix,
  rmReviewIssues,
  validateRmDraft,
  type RmAudit,
  type RmBootstrap,
  type RmDraft,
  type RmMaterial,
  type RmRecord,
  type RmSupplier,
} from "@/lib/rm-domain";
import {
  rmExportRows,
  rmRequest,
  rmReservedNumbers,
  type RmList,
} from "@/lib/rm-repository";
import {
  createRmWorkbook,
  parseRmMasterWorkbook,
  parseRmRegister,
  type RmImportRow,
  type RmMasterImport,
} from "@/lib/rm-workbook";
import { Badge, Button, Empty, Field, Modal, Select, Stat } from "./ui";
import { RmInspectionReportDialog, RmSpecificationsDialog } from './rm-inspection-reports';
import { isRawMaterialsOnly } from '@/lib/module-access';
type Notify = (text: string, error?: boolean) => void;
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The operation could not be completed.";
const date = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split("-").reverse().join("/")
    : value || "—";
const escape = (text: unknown) =>
  String(text ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );
const blankMaster: RmBootstrap = {
  suppliers: [],
  materials: [],
  mapping: [],
  numbering: null,
};
export function RawMaterialsWorkspace({
  actor,
  notify,
  openInspection,
  children,
}: {
  actor: Actor;
  notify: Notify;
  openInspection: (id: string) => Promise<void>;
  children: ReactNode;
}) {
  const [view, setView] = useState("register");
  if (isRawMaterialsOnly(actor))
    return (
      <RawMaterialRegister
        actor={actor}
        notify={notify}
        openInspection={openInspection}
      />
    );
  return (
    <>
      <div className="rm-tabs" aria-label="Raw materials views">
        <Button
          variant={view === "register" ? "primary" : "secondary"}
          onClick={() => setView("register")}
        >
          Raw material incoming register
        </Button>
        <Button
          variant={view === "receipts" ? "primary" : "secondary"}
          onClick={() => setView("receipts")}
        >
          QA inspection queue
        </Button>
      </div>
      {view === "register" ? (
        <RawMaterialRegister
          actor={actor}
          notify={notify}
          openInspection={openInspection}
        />
      ) : (
        children
      )}
    </>
  );
}
function SetAnalysisNumber({
  actor,
  close,
  saved,
}: {
  actor: Actor;
  close: () => void;
  saved: (number: string) => void;
}) {
  const [receivedDate, setReceivedDate] = useState(rmToday()),
    [number, setNumber] = useState(""),
    [reason, setReason] = useState(""),
    [current, setCurrent] = useState<{
      nextAnalysis: string;
      version: number;
      date: string;
    } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setCurrent(null);
    setNumber("");
    setError("");
    if (receivedDate)
      rmRequest<{ nextAnalysis: string; version: number; date: string }>(
        actor,
        "number-state",
        { date: receivedDate },
      )
        .then((result) => {
          if (active) {
            setCurrent(result);
            setNumber(result.nextAnalysis);
          }
        })
        .catch((error) => {
          if (active) setError(message(error));
        });
    return () => {
      active = false;
    };
  }, [actor, receivedDate]);
  return (
    <Modal
      open
      title="Set analysis number"
      description="Set the complete number for the next new delivery in this month. Following deliveries continue in order. Existing entries keep their numbers. Used and voided numbers cannot be reused."
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!current || current.date !== receivedDate || busy) return;
          setBusy(true);
          setError("");
          try {
            const result = await rmRequest<{ nextAnalysis: string }>(
              actor,
              "set-number",
              {},
              {
                date: receivedDate,
                number: number.trim(),
                version: current.version,
                reason,
              },
            );
            saved(result.nextAnalysis);
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Received date / numbering month">
          <input
            type="date"
            required
            value={receivedDate}
            disabled={busy}
            onChange={(event) => setReceivedDate(event.target.value)}
          />
        </Field>
        <p className="rm-scope-note">
          Current next number: {current?.nextAnalysis || "Loading…"}. Setting a
          number does not create a delivery.
        </p>
        <Field
          label="Next analysis number"
          hint="Enter the complete number, for example R612050. The next successful save will use this number, then R612051, R612052 and so on."
        >
          <input
            required
            maxLength={100}
            value={number}
            disabled={!current || busy}
            onChange={(event) => setNumber(event.target.value)}
          />
        </Field>
        <Field label="Reason / register reference">
          <textarea
            required
            minLength={5}
            maxLength={2000}
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {error && (
          <div className="callout danger" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <Button disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!current || busy}>
            {busy ? "Setting…" : "Set"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function RawMaterialRegister({
  actor,
  notify,
  openInspection,
}: {
  actor: Actor;
  notify: Notify;
  openInspection: (id: string) => Promise<void>;
}) {
  const [tab, setTab] = useState("Register"),
    [master, setMaster] = useState<RmBootstrap>(blankMaster),
    [result, setResult] = useState<RmList | null>(null),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState({
      search: "",
      from: "",
      to: "",
      plant: "",
      status: "",
    }),
    [search, setSearch] = useState(""),
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [editor, setEditor] = useState<RmRecord | "new" | null>(null),
    [reportRecord,setReportRecord] = useState<RmRecord|null>(null),
    [specificationsOpen,setSpecificationsOpen] = useState(false),
    [setup, setSetup] = useState(false),
    [numberOpen, setNumberOpen] = useState(false),
    [approvalTarget, setApprovalTarget] = useState<RmSupplier | null>(null),
    [linkTarget, setLinkTarget] = useState<RmMaterial | null>(null),
    [reviewRows, setReviewRows] = useState<RmRecord[] | null>(null),
    [masterEditor, setMasterEditor] = useState<{
      kind: "supplier" | "material";
      item?: RmSupplier | RmMaterial;
    } | null>(null),
    [importKind, setImportKind] = useState<"register" | "masters" | null>(null),
    [selected, setSelected] = useState<Map<string, RmRecord>>(new Map()),
    [exportOpen, setExportOpen] = useState(false),
    [footer, setFooter] = useState({
      preparedBy: actor.name,
      receivedBy: "",
      date: rmToday(),
    });
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    let active = true;
    rmExportRows(actor, {})
      .then((rows) => {
        if (active)
          setReviewRows(
            rows
              .filter((row) => rmReviewIssues(row).length)
              .sort((a, b) => a.analysis_no.localeCompare(b.analysis_no)),
          );
      })
      .catch((error) => {
        if (active) setError(message(error));
      });
    return () => {
      active = false;
    };
  }, [actor, revision]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((old) => ({ ...old, search }));
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let active = true;
    rmRequest<RmBootstrap>(actor, "bootstrap")
      .then((data) => {
        if (active) setMaster(data);
      })
      .catch((error) => {
        if (active) setError(message(error));
      });
    return () => {
      active = false;
    };
  }, [actor, revision]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (filters.from && filters.to && filters.from > filters.to) {
      setError("From date must be before or equal to To date.");
      setLoading(false);
      return;
    }
    rmRequest<RmList>(actor, "list", { ...filters, page: String(page) })
      .then((data) => {
        if (active) {
          setResult(data);
          if (page > Math.max(1, Math.ceil(data.count / 50))) setPage(1);
        }
      })
      .catch((error) => {
        if (active) setError(message(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [actor, filters, page, revision]);
  const setFilter = (field: keyof typeof filters, value: string) => {
    setFilters((old) => ({ ...old, [field]: value }));
    setPage(1);
    setSelected(new Map());
  };
  const counts = result?.stats;
  const printSelected = () => {
    const popup = window.open("", "_blank");
    if (!popup) {
      notify("Allow the register print window to open.", true);
      return;
    }
    popup.opener = null;
    popup.document.write(
      `<!doctype html><html><head><title>Raw material incoming register</title><style>@page{size:A4 landscape;margin:12mm}body{font:10px Arial;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:5px;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}.footer{display:flex;justify-content:space-between;margin-top:24px}</style></head><body><h2>RAW MATERIAL INCOMING</h2><p>Selected register records · Printed ${escape(date(rmToday()))} · Register printing does not confer material approval.</p><table><thead><tr>${rmColumns.map((label) => `<th>${label}</th>`).join("")}</tr></thead><tbody>${[
        ...selected.values(),
      ]
        .map(
          (row) =>
            `<tr>${rmRecordCells(row)
              .map((value) => `<td>${escape(value)}</td>`)
              .join("")}</tr>`,
        )
        .join(
          "",
        )}</tbody></table><div class="footer"><span>Prepare By: ${escape(actor.name)}</span><span>Received By: __________________</span><span>Date: ${escape(date(rmToday()))}</span></div></body></html>`,
    );
    popup.document.close();
    popup.focus();
    popup.print();
  };
  return (
    <div className="rm-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">RAW MATERIALS</div>
          <h1>Raw material incoming register</h1>
          <p>
            Choose a material, confirm its supplier and record each delivery.
          </p>
        </div>
        <div className="actions rm-actions">
          <Button size="sm" onClick={()=>setSpecificationsOpen(true)}>Report templates</Button>
          {master.canSetNumber && (
            <Button size="sm" onClick={() => setNumberOpen(true)}>
              <Settings2 size={15} />
              Set analysis number
            </Button>
          )}
          {actor.role === "Administrator" && (
            <Button size="sm" onClick={() => setSetup(true)}>
              <Settings2 size={15} />
              Numbering & plants
            </Button>
          )}
          {rmCanWrite(actor) && (
            <Button size="sm" onClick={() => setImportKind("register")}>
              <Upload size={15} />
              Import register
            </Button>
          )}
          <Button size="sm" onClick={() => setExportOpen(true)}>
            <Download size={15} />
            Download Excel
          </Button>
          <Button size="sm" disabled={!selected.size} onClick={printSelected}>
            <Printer size={15} />
            Print selected ({selected.size})
          </Button>
          {rmCanWrite(actor) && (
            <Button
              variant="primary"
              size="sm"
              disabled={!master.numbering?.configured}
              onClick={() => setEditor("new")}
            >
              <Plus size={15} />
              Add record
            </Button>
          )}
        </div>
      </div>
      {!isLive && (
        <div className="callout">
          Local demonstration. Records and numbering here stay in this browser;
          production numbering is allocated transactionally by the database.
        </div>
      )}
      {!master.numbering?.configured && (
        <div className="callout">
          Numbering is not configured. An Administrator must enter the verified
          numbering mode and plant mapping before records can be saved.
        </div>
      )}
      <div className="rm-tabs" aria-label="Raw material register sections">
        {["Register", "Needs review", "Material Master", "Supplier Master"].map(
          (name) => (
            <Button
              key={name}
              variant={tab === name ? "primary" : "secondary"}
              onClick={() => setTab(name)}
            >
              {name}
              {name === "Needs review" && reviewRows !== null
                ? ` (${reviewRows.length})`
                : ""}
            </Button>
          ),
        )}
      </div>
      {tab === "Needs review" ? (
        <section className="panel">
          <div className="rm-master-heading">
            <div>
              <h2>Entries needing review</h2>
              <p>
                All accessible records. Verify the source documents, correct
                only confirmed values and enter a reason. Resolved entries leave
                this list automatically.
              </p>
            </div>
            <Button onClick={refresh}>Refresh review list</Button>
          </div>
          {reviewRows === null ? (
            <p role="status">Checking records…</p>
          ) : reviewRows.length === 0 ? (
            <p>No outstanding source issues.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Analysis no.</th>
                    <th>Date</th>
                    <th>Material</th>
                    <th>Check and correct</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewRows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.analysis_no}</td>
                      <td>{date(row.received_date)}</td>
                      <td>{row.data.material.name}</td>
                      <td>
                        {rmReviewIssues(row).map((issue) => (
                          <div key={issue}>{issue}</div>
                        ))}
                      </td>
                      <td>
                        <Button size="sm" onClick={() => setEditor(row)}>
                          Review / correct
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : tab !== "Register" ? (
        <section className="panel">
          <div className="rm-master-heading">
            <h2>{tab}</h2>
            {(rmCanManage(actor) || master.canAddMasters) && (
              <div className="actions">
                {rmCanManage(actor) && (
                  <Button onClick={() => setImportKind("masters")}>
                    <Upload size={15} />
                    Import masters
                  </Button>
                )}
                <Button
                  variant="primary"
                  onClick={() =>
                    setMasterEditor({
                      kind: tab === "Material Master" ? "material" : "supplier",
                    })
                  }
                >
                  <Plus size={15} />
                  Add {tab === "Material Master" ? "material" : "supplier"}
                </Button>
              </div>
            )}
          </div>
          <MasterList
            master={master}
            kind={tab === "Material Master" ? "material" : "supplier"}
            canManage={rmCanManage(actor)}
            approve={
              master.canApproveSuppliers
                ? (item) => setApprovalTarget(item)
                : undefined
            }
            linkSupplier={
              master.canAddMasters && !rmCanManage(actor)
                ? (item) => setLinkTarget(item)
                : undefined
            }
            edit={(kind, item) => setMasterEditor({ kind, item })}
          />
        </section>
      ) : (
        <>
          <p className="rm-scope-note">
            Counts follow the register filters. Upcoming expiry means within 30
            days.
          </p>
          <div className="stats-grid rm-stats">
            {[
              ["Today's incoming", counts?.today],
              ["Pending inspection", counts?.pending],
              ["Approved", counts?.approved],
              ["Rejected", counts?.rejected],
              ["On hold", counts?.hold],
              ["Upcoming expiry", counts?.expiry],
              ["Missing COA", counts?.missingCoa],
            ].map(([title, value]) => (
              <Stat
                key={String(title)}
                title={String(title)}
                value={value === undefined ? "—" : String(value)}
                detail=""
                icon={null}
              />
            ))}
          </div>
          <section className="panel">
            <div className="rm-filters">
              <Field label="Search register">
                <input
                  aria-label="Search raw material register"
                  placeholder="Analysis, material, lot, supplier or D/O…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </Field>
              <Field label="From date">
                <input
                  type="date"
                  value={filters.from}
                  onChange={(event) => setFilter("from", event.target.value)}
                />
              </Field>
              <Field label="To date">
                <input
                  type="date"
                  min={filters.from}
                  value={filters.to}
                  onChange={(event) => setFilter("to", event.target.value)}
                />
              </Field>
              <Field label="Plant">
                <Select
                  value={filters.plant}
                  onChange={(event) => setFilter("plant", event.target.value)}
                >
                  <option value="">All accessible plants</option>
                  <option>A</option>
                  <option>C</option>
                  <option>GMP</option>
                  <option>LD</option>
                </Select>
              </Field>
              <Field label="Inspection status">
                <Select
                  value={filters.status}
                  onChange={(event) => setFilter("status", event.target.value)}
                >
                  <option value="">All statuses</option>
                  {rmStatuses.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </Select>
              </Field>
              <Button
                disabled={loading}
                aria-label="Refresh incoming register"
                onClick={() => {
                  setSelected(new Map());
                  refresh();
                }}
              >
                <RefreshCw size={16} />
              </Button>
            </div>
            {error && (
              <div className="callout danger" role="alert">
                {error}
              </div>
            )}
            {loading ? (
              <p className="rm-loading" role="status">
                Loading incoming register…
              </p>
            ) : !result?.rows.length ? (
              <Empty
                title="No incoming records"
                description="Add a delivery or change the search and filters."
              />
            ) : (
              <div className="table-scroll">
                <table className="data-table rm-register-table">
                  <thead>
                    <tr>
                      <th>Select</th>
                      {rmColumns.map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                      <th>Status / action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.analysis_no}`}
                            checked={selected.has(row.id)}
                            onChange={(event) =>
                              setSelected((old) => {
                                const next = new Map(old);
                                if (event.target.checked) next.set(row.id, row);
                                else next.delete(row.id);
                                return next;
                              })
                            }
                          />
                        </td>
                        {rmRecordCells(row).map((value, index) => (
                          <td key={index}>
                            {index === 1 ? (
                              <button
                                className="table-link"
                                onClick={() => setEditor(row)}
                              >
                                {row.analysis_no}
                              </button>
                            ) : [0, 13].includes(index) ? (
                              <span
                                className={
                                  index === 13 &&
                                  row.data.expiry &&
                                  row.data.expiry < rmToday()
                                    ? "rm-expired"
                                    : ""
                                }
                              >
                                {date(String(value || ""))}
                                {index === 13 &&
                                row.data.expiry &&
                                row.data.expiry < rmToday()
                                  ? " · Expired"
                                  : ""}
                              </span>
                            ) : index === 4 ? (
                              <>
                                {value}
                                <small>{row.data.material.uom}</small>
                              </>
                            ) : (
                              String(value ?? "") || "—"
                            )}
                          </td>
                        ))}
                        <td>
                          <Badge
                            tone={
                              row.status === "Approved"
                                ? "green"
                                : row.status === "Rejected"
                                  ? "red"
                                  : "amber"
                            }
                          >
                            {row.status}
                          </Badge>
                          {row.data.historical && (
                            <small>Historical source entry</small>
                          )}
                          <Button size="sm" onClick={() => setEditor(row)}>
                            Details / correct
                          </Button>
                          {!row.voided&&!row.lot_id&&<Button size="sm" onClick={()=>setReportRecord(row)}>Inspection report</Button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="table-footer">
              <span>{result?.count || 0} records · 50 per page</span>
              <div className="actions">
                <Button
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <span>
                  Page {page} of{" "}
                  {Math.max(1, Math.ceil((result?.count || 0) / 50))}
                </span>
                <Button
                  size="sm"
                  disabled={page * 50 >= (result?.count || 0) || loading}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </section>
        </>
      )}
      {editor && (
        <RecordEditor
          actor={actor}
          initial={editor === "new" ? undefined : editor}
          openReport={(row)=>{setEditor(null);setReportRecord(row);}}
          master={master}
          close={() => setEditor(null)}
          notify={notify}
          saved={() => {
            setEditor(null);
            setSelected(new Map());
            refresh();
          }}
          addedNext={() => {
            refresh();
          }}
          openInspection={openInspection}
        />
      )}
      {reportRecord&&<RmInspectionReportDialog actor={actor} record={reportRecord} close={()=>setReportRecord(null)} saved={()=>{setSelected(new Map());refresh();}}/>}
      {specificationsOpen&&<RmSpecificationsDialog actor={actor} master={master} close={()=>setSpecificationsOpen(false)}/>}
      {approvalTarget && (
        <SupplierApproval
          actor={actor}
          supplier={approvalTarget}
          close={() => setApprovalTarget(null)}
          saved={() => {
            setApprovalTarget(null);
            refresh();
            notify("Supplier approved and available for incoming deliveries.");
          }}
        />
      )}
      {linkTarget && (
        <LinkMaterialSupplier
          actor={actor}
          material={linkTarget}
          master={master}
          close={() => setLinkTarget(null)}
          saved={() => {
            setLinkTarget(null);
            refresh();
            notify(
              "Supplier linked to this material and available for selection.",
            );
          }}
        />
      )}
      {masterEditor && (
        <MasterEditor
          actor={actor}
          master={master}
          editor={masterEditor}
          close={() => setMasterEditor(null)}
          saved={() => {
            setMasterEditor(null);
            refresh();
            notify("Master data saved.");
          }}
        />
      )}
      {setup && (
        <NumberingSetup
          actor={actor}
          master={master}
          close={() => setSetup(false)}
          saved={() => {
            setSetup(false);
            refresh();
            notify(
              "Verified numbering and plant mapping saved with audit history.",
            );
          }}
        />
      )}
      {numberOpen && (
        <SetAnalysisNumber
          actor={actor}
          close={() => setNumberOpen(false)}
          saved={(number) => {
            setNumberOpen(false);
            refresh();
            notify(
              `Next analysis number set to ${number}. Subsequent saves continue automatically.`,
            );
          }}
        />
      )}
      {importKind && (
        <RegisterImport
          actor={actor}
          master={master}
          kind={importKind}
          close={() => setImportKind(null)}
          saved={(summary) => {
            setImportKind(null);
            refresh();
            notify(summary);
          }}
        />
      )}
      <Modal
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="Download raw material incoming register"
        description="All filtered records are exported in the supplied workbook's fourteen-field layout, with the original footer. Historical COA and Sign values remain source values, not new approvals."
      >
        <div className="coa-form-grid">
          <Field label="Prepare By">
            <input
              value={footer.preparedBy}
              onChange={(event) =>
                setFooter({ ...footer, preparedBy: event.target.value })
              }
            />
          </Field>
          <Field label="Received By">
            <input
              value={footer.receivedBy}
              onChange={(event) =>
                setFooter({ ...footer, receivedBy: event.target.value })
              }
            />
          </Field>
          <Field label="Date">
            <input
              type="date"
              value={footer.date}
              onChange={(event) =>
                setFooter({ ...footer, date: event.target.value })
              }
            />
          </Field>
        </div>
        <div className="modal-actions">
          <Button disabled={busy} onClick={() => setExportOpen(false)}>
            Close
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const template = await fetch(
                  "/templates/raw-material-incoming-blank.xlsx",
                );
                if (!template.ok)
                  throw new Error("Register template is unavailable.");
                const rows = await rmExportRows(actor, filters),
                  book = await createRmWorkbook(
                    rows,
                    await template.arrayBuffer(),
                    footer,
                  );
                download(
                  new Uint8Array(await book.xlsx.writeBuffer()),
                  `RAW_MATERIAL_INCOMING_${rmToday()}.xlsx`,
                );
                notify(`${rows.length} register records exported.`);
                setExportOpen(false);
              } catch (error) {
                notify(message(error), true);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Preparing workbook…" : "Download filtered records"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    ),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function SupplierApproval({
  actor,
  supplier,
  close,
  saved,
}: {
  actor: Actor;
  supplier: RmSupplier;
  close: () => void;
  saved: () => void;
}) {
  const [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Modal
      open
      title={`Approve supplier: ${supplier.name}`}
      description="Confirm this supplier is approved for incoming deliveries. Your name, reason and the previous status will be recorded."
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            await rmRequest(
              actor,
              "approve-supplier",
              {},
              { id: supplier.id, version: supplier.version, reason },
            );
            saved();
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Approval reference / reason">
          <textarea
            required
            minLength={5}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={busy}
          />
        </Field>
        {error && (
          <div className="callout danger" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy}>
            {busy ? "Approving…" : "Approve supplier"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function LinkMaterialSupplier({
  actor,
  material,
  master,
  close,
  saved,
}: {
  actor: Actor;
  material: RmMaterial;
  master: RmBootstrap;
  close: () => void;
  saved: () => void;
}) {
  const [supplierId, setSupplierId] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const choices = master.suppliers.filter(
    (s) =>
      s.active &&
      s.approval === "Approved" &&
      !material.suppliers.includes(s.id),
  );
  return (
    <Modal
      open
      title={`Link supplier: ${material.name}`}
      description="Add an approved alternative supplier for this material. The default supplier stays the same."
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            await rmRequest(
              actor,
              "link-supplier",
              {},
              {
                materialId: material.id,
                supplierId,
                version: material.version,
                reason,
              },
            );
            saved();
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Approved supplier">
          <Select
            required
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
            disabled={busy}
          >
            <option value="">Choose supplier…</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Supplier link reference / reason">
          <textarea
            required
            minLength={5}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={busy}
          />
        </Field>
        {error && (
          <div className="callout danger" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !supplierId}>
            {busy ? "Linking…" : "Link supplier"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function MasterList({
  master,
  kind,
  canManage,
  edit,
  approve,
  linkSupplier,
}: {
  master: RmBootstrap;
  kind: "supplier" | "material";
  canManage: boolean;
  edit: (kind: "supplier" | "material", item: RmSupplier | RmMaterial) => void;
  approve?: (supplier: RmSupplier) => void;
  linkSupplier?: (material: RmMaterial) => void;
}) {
  const [search, setSearch] = useState("");
  const rows = (
    kind === "supplier" ? master.suppliers : master.materials
  ).filter((item) =>
    `${item.code} ${item.name}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="rm-master-search">
        <input
          aria-label={`Search ${kind} master`}
          placeholder="Search code or name…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {!rows.length ? (
        <Empty
          title={`No ${kind} masters`}
          description="An authorized QA administrator can add or import master data."
        />
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Configuration</th>
                <th>Active</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id}>
                  <td>{item.code}</td>
                  <td>{item.name}</td>
                  <td>
                    {"approval" in item ? (
                      <>
                        {item.approval}
                        <small>{item.contact}</small>
                        <small>
                          Materials:{" "}
                          {master.materials
                            .filter((m) => m.suppliers.includes(item.id))
                            .map((m) => m.name)
                            .join(", ") || "None linked"}
                        </small>
                      </>
                    ) : (
                      <>
                        {item.uom} ·{" "}
                        {item.kg_factor === null
                          ? "No weight factor"
                          : `${item.kg_factor} kg / ${item.uom}`}
                        <small>
                          Default supplier:{" "}
                          {
                            master.suppliers.find(
                              (s) => s.id === item.default_supplier_id,
                            )?.name
                          }
                        </small>
                        <small>
                          Default plant:{" "}
                          {item.default_plant || "Not configured"}
                        </small>
                      </>
                    )}
                  </td>
                  <td>{item.active ? "Active" : "Inactive"}</td>
                  <td>
                    {linkSupplier && !("approval" in item) && (
                      <Button size="sm" onClick={() => linkSupplier(item)}>
                        Link supplier
                      </Button>
                    )}
                    {approve &&
                      "approval" in item &&
                      item.active &&
                      item.approval === "Pending" && (
                        <Button size="sm" onClick={() => approve(item)}>
                          Approve supplier
                        </Button>
                      )}
                    {canManage ? (
                      <Button size="sm" onClick={() => edit(kind, item)}>
                        Edit / deactivate
                      </Button>
                    ) : (approve &&
                        "approval" in item &&
                        item.approval === "Pending") ||
                      (linkSupplier && !("approval" in item)) ? null : (
                      "Read only"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
function RecordEditor({
  actor,
  initial,
  master,
  close,
  saved,
  addedNext,
  notify,
  openInspection,
  openReport,
}: {
  actor: Actor;
  initial?: RmRecord;
  master: RmBootstrap;
  close: () => void;
  saved: () => void;
  addedNext: () => void;
  notify: Notify;
  openInspection: (id: string) => Promise<void>;
  openReport: (record: RmRecord) => void;
}) {
  const [record, setRecord] = useState(initial),
    [draft, setDraft] = useState<RmDraft>(
      initial
        ? { ...initial.data, version: initial.version, reason: "" }
        : rmNewDraft(),
    ),
    [materialSearch, setMaterialSearch] = useState(
      initial
        ? `${initial.data.material.code} · ${initial.data.material.name}`
        : "",
    ),
    [audit, setAudit] = useState<RmAudit[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [inspectionOpen, setInspectionOpen] = useState(false),
    [inspection, setInspection] = useState({
      grn: "",
      line: "",
      manufactured: "",
      po: "",
      sds: false,
    }),
    [keepNext, setKeepNext] = useState(false);
  useEffect(() => {
    if (!initial) return;
    let active = true;
    rmRequest<{ record: RmRecord; audit: RmAudit[] }>(actor, "view", {
      id: initial.id,
    })
      .then((data) => {
        if (active) {
          setRecord(data.record);
          setDraft({
            ...data.record.data,
            version: data.record.version,
            reason: "",
          });
          setAudit(data.audit);
        }
      })
      .catch((error) => setError(message(error)));
    return () => {
      active = false;
    };
  }, [actor, initial]);
  const currentMaterial = master.materials.find(
      (item) => item.id === draft.materialId,
    ),
    material =
      record?.material_id === draft.materialId
        ? {
            ...record.data.material,
            suppliers: currentMaterial?.suppliers || [],
          }
        : currentMaterial,
    readOnly = !rmCanWrite(actor) || !!record?.voided,
    linked = !!record?.lot_id || !!record?.report_id;
  const productLocked = readOnly || linked;
  const effectivePlant = (mapping: {
    code: string;
    plant_id: "A" | "C" | null;
  }) =>
    record?.business_plant === mapping.code
      ? record.plant_id
      : mapping.plant_id;
  const suppliers = master.suppliers.filter(
    (item) =>
      material?.suppliers.includes(item.id) || item.id === draft.supplierId,
  );
  const set = (key: keyof RmDraft, value: unknown) =>
    setDraft((old) => ({ ...old, [key]: value }));
  return (
    <Modal
      open
      wide
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={
        record ? `Analysis ${record.analysis_no}` : "Add incoming raw material"
      }
      description="A saved sign identifies the authenticated QA operator. Material approval and laboratory testing remain in the existing Incoming QA workflow."
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const valid = validateRmDraft(actor, draft, master, record),
              data = await rmRequest<{ record: RmRecord }>(
                actor,
                "save",
                {},
                valid,
              );
            notify(`Saved analysis ${data.record.analysis_no}.`);
            if (keepNext && !record) {
              const next = rmNewDraft(material, draft.supplierId);
              next.plant = draft.plant;
              setDraft(next);
              addedNext();
              setKeepNext(false);
            } else saved();
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="rm-form-grid">
          <Field label="Date">
            <input
              type="date"
              required
              value={draft.date}
              disabled={productLocked}
              onChange={(event) => set("date", event.target.value)}
            />
          </Field>
          <Field label="Analysis No.">
            <input
              readOnly
              value={record?.analysis_no || "Generated on successful save"}
            />
          </Field>
          <Field
            label="Raw Material"
            hint="Search by code or name and choose the matching material."
          >
            <input
              autoFocus
              required
              list="rm-materials"
              value={materialSearch}
              disabled={productLocked}
              onChange={(event) => {
                const text = event.target.value;
                setMaterialSearch(text);
                const match = master.materials.find(
                  (item) =>
                    `${item.code} · ${item.name}` === text && item.active,
                );
                setDraft((old) =>
                  match
                    ? rmSelectMaterial(old, match)
                    : { ...old, materialId: "", supplierId: "", qtyKg: null },
                );
              }}
            />
            <datalist id="rm-materials">
              {master.materials
                .filter((item) => item.active)
                .map((item) => (
                  <option key={item.id} value={`${item.code} · ${item.name}`} />
                ))}
            </datalist>
          </Field>
          <Field label="Supplier">
            <Select
              required
              value={draft.supplierId}
              disabled={productLocked}
              onChange={(event) => set("supplierId", event.target.value)}
            >
              <option value="">Choose authorized supplier…</option>
              {suppliers.map((item) => (
                <option
                  key={item.id}
                  value={item.id}
                  disabled={!item.active || item.approval !== "Approved"}
                >
                  {item.name} · {item.approval}
                  {item.id === material?.default_supplier_id
                    ? " · Default"
                    : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="D/O Number">
            <input
              required
              maxLength={200}
              value={draft.deliveryOrder}
              disabled={productLocked}
              onChange={(event) => set("deliveryOrder", event.target.value)}
            />
          </Field>
          <Field
            label="Pack quantity (optional)"
            hint="For example 25 X 20KG, 20,000KG or 50GM. Clear this to use numeric quantity and the material conversion."
          >
            <input
              maxLength={100}
              value={draft.quantityText || ""}
              disabled={productLocked}
              onChange={(event) => {
                const quantityText = event.target.value;
                const pack = rmParseQuantity(quantityText);
                setDraft({
                  ...draft,
                  quantityText,
                  ...(pack ? { quantity: pack.quantity, qtyKg: pack.kg } : {}),
                });
              }}
            />
          </Field>
          <Field
            label={
              rmParseQuantity(draft.quantityText || "")
                ? "Quantity from pack entry"
                : `Quantity${material ? ` (${material.uom})` : ""}`
            }
          >
            <input
              type="number"
              min="0.000001"
              max="999999999999999"
              step="any"
              required
              value={draft.quantity || ""}
              readOnly={!!draft.quantityText}
              disabled={productLocked}
              onChange={(event) => {
                const quantity = Number(event.target.value);
                setDraft({
                  ...draft,
                  quantity,
                  qtyKg:
                    material?.kg_factor != null && quantity > 0
                      ? quantity * material.kg_factor
                      : null,
                });
              }}
            />
          </Field>
          <Field
            label="QTY/KG"
            hint={
              draft.quantityText
                ? "Calculated from the pack entry. Historical recorded kg are retained."
                : material?.kg_factor != null
                  ? `${material.kg_factor} kg per ${material.uom}; calculated automatically.`
                  : "No conversion factor. Enter kg if known, otherwise leave blank."
            }
          >
            <input
              type="number"
              min="0.000001"
              step="any"
              value={draft.qtyKg ?? ""}
              readOnly={
                (!!draft.quantityText && !record?.data.historical) ||
                (material?.kg_factor != null && !record?.data.historical)
              }
              disabled={productLocked}
              onChange={(event) =>
                set(
                  "qtyKg",
                  event.target.value ? Number(event.target.value) : null,
                )
              }
            />
          </Field>
          <Field label="Lot Number">
            <input
              required
              maxLength={200}
              value={draft.lotNumber}
              disabled={productLocked}
              onChange={(event) => set("lotNumber", event.target.value)}
            />
          </Field>
          <Field label="COA">
            <Select
              value={linked ? record!.coa : draft.coa}
              disabled={productLocked}
              onChange={(event) => set("coa", event.target.value)}
            >
              <option>Pending verification</option>
              <option>Verified</option>
              <option>Not acceptable</option>
            </Select>
          </Field>
          <Field label="Plant">
            <Select
              required
              value={draft.plant}
              disabled={productLocked}
              onChange={(event) => set("plant", event.target.value)}
            >
              <option value="">Choose mapped plant…</option>
              {master.mapping.map((mapping) => (
                <option
                  key={mapping.code}
                  value={mapping.code}
                  disabled={
                    !effectivePlant(mapping) ||
                    !actor.plants.includes(
                      effectivePlant(mapping) === "A" ? "Plant A" : "Plant C",
                    )
                  }
                >
                  {mapping.code} ·{" "}
                  {effectivePlant(mapping)
                    ? `Plant ${effectivePlant(mapping)}`
                    : "Mapping required"}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="STA">
            <input
              maxLength={100}
              value={draft.sta}
              disabled={readOnly}
              onChange={(event) => set("sta", event.target.value)}
            />
          </Field>
          <Field label="EXP">
            <input
              type="date"
              value={draft.expiry}
              disabled={productLocked}
              onChange={(event) => set("expiry", event.target.value)}
            />
          </Field>
          <Field
            label={record?.data.historical ? "Historical source sign" : "Sign"}
          >
            <input
              readOnly
              value={
                record?.data.historical?.sign || record?.data.sign || actor.name
              }
            />
          </Field>
        </div>
        <label className="access-check">
          <input
            type="checkbox"
            checked={
              linked
                ? (record?.coa_document_present ?? draft.coaPresent)
                : draft.coaPresent
            }
            disabled={productLocked}
            onChange={(event) => set("coaPresent", event.target.checked)}
          />
          COA document is available for this delivery
        </label>
        {draft.coa !== "Pending verification" && (
          <Field label="COA verification reference / findings">
            <textarea
              required
              maxLength={1000}
              value={draft.coaReason}
              disabled={productLocked}
              onChange={(event) => set("coaReason", event.target.value)}
            />
          </Field>
        )}
        {draft.expiry && draft.expiry < rmToday() && (
          <div className="callout danger">
            Expired material: EXP is {date(draft.expiry)}. Saving this register
            entry does not approve or release it.
          </div>
        )}
        {linked && (
          <div className="callout">
            Inspection-linked delivery details and COA verification are
            controlled in Incoming QA. Remarks and STA can be corrected here
            with a reason.
          </div>
        )}
        {record?.data.historical &&
          (record.data.quantity === null || !record.data.deliveryOrder) && (
            <div className="callout danger">
              This source entry has missing quantity or D/O details. Correct
              these before starting an inspection.
            </div>
          )}
        {record?.data.historical?.expiry && !record.data.expiry && (
          <div className="callout danger">
            Invalid source EXP: {record.data.historical.expiry}. Enter the
            verified expiry date when available. The original text remains in
            the audit history and export until corrected.
          </div>
        )}
        {record?.data.quantityText &&
          Math.abs(
            (rmParseQuantity(record.data.quantityText)?.kg ?? 0) -
              (record.data.qtyKg ?? 0),
          ) > 0.001 && (
            <div className="callout danger">
              Source weight needs review: pack entry calculates{" "}
              {rmParseQuantity(record.data.quantityText)?.kg} kg; recorded
              QTY/KG is {record.data.qtyKg ?? "blank"}. The recorded value has
              been preserved.
            </div>
          )}
        {record?.data.historical && (
          <div className="callout">
            Historical workbook entry. Original COA:{" "}
            {record.data.historical.coa || "Blank"}. Original sign:{" "}
            {record.data.historical.sign || "Blank"}. These source values do not
            create a new verification or approval.
          </div>
        )}
        <Field label="Remarks">
          <textarea
            maxLength={2000}
            value={draft.remarks}
            disabled={readOnly}
            onChange={(event) => set("remarks", event.target.value)}
          />
        </Field>
        <Field
          label="Repeated delivery / lot justification"
          hint="If the lot or D/O was registered before, explain the legitimate repeat delivery. The original entry is retained."
        >
          <textarea
            maxLength={2000}
            value={draft.duplicateReason}
            disabled={readOnly}
            onChange={(event) => set("duplicateReason", event.target.value)}
          />
        </Field>
        {record && (
          <Field label="Reason for correction">
            <textarea
              required
              minLength={5}
              maxLength={2000}
              value={draft.reason}
              disabled={readOnly}
              onChange={(event) => set("reason", event.target.value)}
            />
          </Field>
        )}
        {error && (
          <div className="callout danger" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" disabled={busy} onClick={close}>
            Close
          </Button>
          {!readOnly && (
            <>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => setKeepNext(false)}
              >
                {busy ? "Saving…" : "Save Record"}
              </Button>
              {!record && (
                <Button disabled={busy} onClick={() => setKeepNext(true)}>
                  Save & Add Next
                </Button>
              )}
            </>
          )}
        </div>
      </form>
      {record && (
        <div className="rm-record-actions">
          {!record.voided&&!record.lot_id&&<Button onClick={()=>openReport(record)}>Open G33-05 inspection report</Button>}
          {record.report_id ? <span>This delivery has a G33-05 inspection report. Open Inspection report from the register to complete it or make a correction.</span> : linked ? (
            isRawMaterialsOnly(actor) ? (
              <span>
                Incoming QA inspection created. The QA team handles testing and
                release.
              </span>
            ) : (
              <Button
                onClick={async () => {
                  try {
                    await openInspection(record.lot_id!);
                    close();
                  } catch (error) {
                    setError(message(error));
                  }
                }}
              >
                Open Incoming QA inspection
              </Button>
            )
          ) : (
            !readOnly && (
              <>
                <Button onClick={() => setInspectionOpen(true)}>
                  Start Incoming QA inspection
                </Button>
                <Button
                  variant="danger"
                  onClick={async () => {
                    const reason = window.prompt(
                      "Reason for void (at least 5 characters). The analysis number will remain reserved.",
                    );
                    if (!reason) return;
                    setBusy(true);
                    try {
                      await rmRequest(
                        actor,
                        "void",
                        {},
                        { id: record.id, version: record.version, reason },
                      );
                      notify(
                        "Record voided; analysis number remains reserved.",
                      );
                      saved();
                    } catch (error) {
                      setError(message(error));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Void record
                </Button>
              </>
            )
          )}
        </div>
      )}
      {audit.length > 0 && (
        <div className="coa-history">
          <h3>Audit history</h3>
          {audit.map((entry) => (
            <details key={entry.id}>
              <summary>
                {entry.action} · {entry.actor_name} ·{" "}
                {new Date(entry.created_at).toLocaleString("en-GB")}
              </summary>
              <p>{entry.reason}</p>
              <pre>
                {JSON.stringify(
                  { before: entry.before_data, after: entry.after_data },
                  null,
                  2,
                )}
              </pre>
            </details>
          ))}
        </div>
      )}
      <Modal
        open={inspectionOpen}
        onOpenChange={setInspectionOpen}
        title="Start the existing Incoming QA workflow"
        description="Supply the actual receipt references. Product, supplier, lot and quantity come from this register entry; document checks start Pending."
      >
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              const result = await rmRequest<{ lotId: string }>(
                actor,
                "inspection",
                {},
                { ...inspection, id: record!.id, version: record!.version },
              );
              await openInspection(result.lotId);
              saved();
            } catch (error) {
              setError(message(error));
              setInspectionOpen(false);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Actual GRN">
            <input
              required
              value={inspection.grn}
              onChange={(event) =>
                setInspection({ ...inspection, grn: event.target.value })
              }
            />
          </Field>
          <Field label="Material line">
            <input
              required
              value={inspection.line}
              onChange={(event) =>
                setInspection({ ...inspection, line: event.target.value })
              }
            />
          </Field>
          <Field label="PO (optional)">
            <input
              value={inspection.po}
              onChange={(event) =>
                setInspection({ ...inspection, po: event.target.value })
              }
            />
          </Field>
          <Field label="Manufacturing date (if available)">
            <input
              type="date"
              value={inspection.manufactured}
              onChange={(event) =>
                setInspection({
                  ...inspection,
                  manufactured: event.target.value,
                })
              }
            />
          </Field>
          <label className="access-check">
            <input
              type="checkbox"
              checked={inspection.sds}
              onChange={(event) =>
                setInspection({ ...inspection, sds: event.target.checked })
              }
            />
            SDS is available
          </label>
          <div className="modal-actions">
            <Button type="button" onClick={() => setInspectionOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={busy}>
              Create inspection with pending checks
            </Button>
          </div>
        </form>
      </Modal>
    </Modal>
  );
}

function MasterEditor({
  actor,
  master,
  editor,
  close,
  saved,
}: {
  actor: Actor;
  master: RmBootstrap;
  editor: { kind: "supplier" | "material"; item?: RmSupplier | RmMaterial };
  close: () => void;
  saved: () => void;
}) {
  const [data, setData] = useState<Record<string, any>>(
    editor.item
      ? { ...editor.item, reason: "" }
      : editor.kind === "supplier"
        ? {
            id: crypto.randomUUID(),
            code: "",
            name: "",
            contact: "",
            approval: "Pending",
            active: true,
            version: 0,
            reason: "",
          }
        : {
            id: crypto.randomUUID(),
            code: "",
            name: "",
            default_supplier_id: "",
            suppliers: [],
            default_plant: "",
            uom: "",
            kg_factor: null,
            active: true,
            version: 0,
            reason: "",
          },
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const set = (key: string, value: unknown) =>
    setData((old) => ({ ...old, [key]: value }));
  return (
    <Modal
      open
      wide
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={`${editor.item ? "Edit" : "Add"} ${editor.kind}`}
      description="Master changes apply to future selections. Existing register entries retain their saved product and supplier snapshots."
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            await rmRequest(actor, "master", {}, { kind: editor.kind, data });
            saved();
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="rm-form-grid">
          <Field label="Code">
            <input
              required
              maxLength={80}
              value={data.code}
              onChange={(event) => set("code", event.target.value)}
            />
          </Field>
          <Field label="Name">
            <input
              required
              maxLength={200}
              value={data.name}
              onChange={(event) => set("name", event.target.value)}
            />
          </Field>
          {editor.kind === "supplier" ? (
            <>
              <Field label="Contact information (optional)">
                <textarea
                  maxLength={1000}
                  value={data.contact}
                  onChange={(event) => set("contact", event.target.value)}
                />
              </Field>
              <Field label="Approval status">
                <Select
                  value={data.approval}
                  disabled={!rmCanManage(actor) && !master.canApproveSuppliers}
                  onChange={(event) => set("approval", event.target.value)}
                >
                  <option>Pending</option>
                  <option>Approved</option>
                  {rmCanManage(actor) && <option>Rejected</option>}
                </Select>
                {master.canApproveSuppliers && !rmCanManage(actor) ? (
                  <small>
                    Select Approved after verifying this supplier to use it
                    immediately.
                  </small>
                ) : (
                  !rmCanManage(actor) && (
                    <small>
                      New suppliers start Pending. A QA Manager or Administrator
                      reviews approval.
                    </small>
                  )
                )}
              </Field>
            </>
          ) : (
            <>
              <Field label="Unit of measurement">
                <input
                  required
                  maxLength={30}
                  value={data.uom}
                  placeholder="Enter the confirmed unit"
                  onChange={(event) => set("uom", event.target.value)}
                />
              </Field>
              <Field label="Weight conversion: kg per unit (optional)">
                <input
                  type="number"
                  step="any"
                  min="0.000000001"
                  max="999999999999"
                  value={data.kg_factor ?? ""}
                  onChange={(event) =>
                    set(
                      "kg_factor",
                      event.target.value ? Number(event.target.value) : null,
                    )
                  }
                />
              </Field>
              <Field label="Default supplier">
                <Select
                  required
                  value={data.default_supplier_id}
                  onChange={(event) =>
                    setData((old) => ({
                      ...old,
                      default_supplier_id: event.target.value,
                      suppliers: [
                        ...new Set([...old.suppliers, event.target.value]),
                      ],
                    }))
                  }
                >
                  <option value="">Choose supplier…</option>
                  {master.suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name} · {supplier.approval}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Default plant (optional)">
                <Select
                  value={data.default_plant || ""}
                  onChange={(event) =>
                    set("default_plant", event.target.value || null)
                  }
                >
                  <option value="">Operator chooses plant</option>
                  <option>A</option>
                  <option>C</option>
                  <option>GMP</option>
                  <option>LD</option>
                </Select>
              </Field>
            </>
          )}
        </div>
        {editor.kind === "material" && (
          <fieldset className="rm-supplier-options">
            <legend>Authorized suppliers</legend>
            {master.suppliers.map((supplier) => (
              <label className="access-check" key={supplier.id}>
                <input
                  type="checkbox"
                  checked={data.suppliers.includes(supplier.id)}
                  disabled={data.default_supplier_id === supplier.id}
                  onChange={(event) =>
                    set(
                      "suppliers",
                      event.target.checked
                        ? [...data.suppliers, supplier.id]
                        : data.suppliers.filter(
                            (id: string) => id !== supplier.id,
                          ),
                    )
                  }
                />
                {supplier.name} · {supplier.approval}
              </label>
            ))}
          </fieldset>
        )}
        <label className="access-check">
          <input
            type="checkbox"
            checked={data.active}
            onChange={(event) => set("active", event.target.checked)}
          />
          Active
        </label>
        {editor.item && (
          <Field label="Reason for master change">
            <textarea
              required
              minLength={5}
              maxLength={2000}
              value={data.reason}
              onChange={(event) => set("reason", event.target.value)}
            />
          </Field>
        )}
        {error && (
          <div className="callout danger" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy}>
            {busy ? "Saving…" : "Save master"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function NumberingSetup({
  actor,
  master,
  close,
  saved,
}: {
  actor: Actor;
  master: RmBootstrap;
  close: () => void;
  saved: () => void;
}) {
  const config = master.numbering;
  const [data, setData] = useState({
      mode: config?.mode || "continuous",
      prefix: config?.prefix || "",
      suffix: config?.suffix || "",
      width: config?.width || 1,
      next_number: config?.configured ? String(config.next_number) : "",
      version: config?.version || 1,
      gmp: master.mapping.find((row) => row.code === "GMP")?.plant_id || "",
      ld: master.mapping.find((row) => row.code === "LD")?.plant_id || "",
      reason: "",
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title="Verified numbering and plant setup"
      description="Monthly mode uses the received date and starts a separate sequence for each month. All existing and voided numbers remain reserved. Plant A and C map directly; configure legacy codes only when used."
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            await rmRequest(
              actor,
              "configure",
              {},
              { ...data, next_number: Number(data.next_number) },
            );
            saved();
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="rm-form-grid">
          <Field label="Numbering mode">
            <Select
              value={data.mode}
              onChange={(event) =>
                setData({
                  ...data,
                  mode: event.target.value as "continuous" | "monthly",
                })
              }
            >
              <option value="continuous">Continuous sequence</option>
              <option value="monthly">Separate sequence each month</option>
            </Select>
          </Field>
          <Field
            label="Number prefix"
            hint="Monthly example: R{Y}{MM}; {YYYY} gives the full year."
          >
            <input
              maxLength={32}
              value={data.prefix}
              onChange={(event) =>
                setData({ ...data, prefix: event.target.value })
              }
            />
          </Field>
          <Field label="Number suffix">
            <input
              maxLength={32}
              value={data.suffix}
              onChange={(event) =>
                setData({ ...data, suffix: event.target.value })
              }
            />
          </Field>
          <Field label="Minimum number digits">
            <input
              type="number"
              required
              min={1}
              max={15}
              value={data.width}
              onChange={(event) =>
                setData({ ...data, width: Number(event.target.value) })
              }
            />
          </Field>
          <Field
            label="Verified next number"
            hint={
              data.mode === "monthly"
                ? "Starting sequence for each month, normally 1. Existing numbers in that month are skipped."
                : "Enter the next unused numeric part after the latest Excel analysis number."
            }
          >
            <input
              type="number"
              required
              min={
                data.mode === "monthly"
                  ? 1
                  : config?.configured
                    ? config.next_number
                    : 1
              }
              max="9007199254740991"
              step={1}
              value={data.next_number}
              onChange={(event) =>
                setData({ ...data, next_number: event.target.value })
              }
            />
          </Field>
          {(
            [
              ["gmp", "GMP"],
              ["ld", "LD"],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={`${label} maps to (optional)`}>
              <Select
                value={data[key]}
                onChange={(event) =>
                  setData({ ...data, [key]: event.target.value })
                }
              >
                <option value="">Confirm security plant…</option>
                {actor.plants.map((plant) => (
                  <option key={plant} value={plant === "Plant A" ? "A" : "C"}>
                    {plant}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
        </div>
        <p className="rm-scope-note">
          Format preview:{" "}
          {data.next_number
            ? `${data.mode === "monthly" ? rmNumberPrefix(data.prefix, rmToday()) : data.prefix}${data.next_number.padStart(data.width, "0")}${data.suffix}`
            : "Enter the verified next number"}
          . This preview does not reserve a number.
        </p>
        <Field label="Reason / Excel reference">
          <textarea
            required
            minLength={5}
            maxLength={2000}
            value={data.reason}
            onChange={(event) =>
              setData({ ...data, reason: event.target.value })
            }
          />
        </Field>
        {error && (
          <div className="callout danger" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy}>
            {busy ? "Saving…" : "Save verified configuration"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function RegisterImport({
  actor,
  master,
  kind,
  close,
  saved,
}: {
  actor: Actor;
  master: RmBootstrap;
  kind: "register" | "masters";
  close: () => void;
  saved: (summary: string) => void;
}) {
  const [file, setFile] = useState<File>(),
    [rows, setRows] = useState<RmImportRow[]>([]),
    [masters, setMasters] = useState<RmMasterImport[]>([]),
    [errors, setErrors] = useState<string[]>([]),
    [ignored, setIgnored] = useState(0),
    [reserved, setReserved] = useState<Set<string>>(new Set()),
    [busy, setBusy] = useState(false),
    [hash, setHash] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [progress, setProgress] = useState("");
  return (
    <Modal
      open
      wide
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={
        kind === "register"
          ? "Import historical incoming register"
          : "Import material / supplier masters"
      }
      description={
        kind === "register"
          ? "The original fourteen fields and historical analysis numbers are preserved. Blank rows and prefilled OK / STA / plant / name rows are ignored. Historical COA and signatures are source values and do not approve materials."
          : "Use row-one headers. Suppliers: Supplier Code, Supplier Name, Contact. Materials: Material Code, Material Name, Default Supplier Code, Alternative Supplier Codes, Default Plant, Unit, KG Factor. Import suppliers first; imported suppliers start Pending approval."
      }
    >
      <Field label="Excel workbook">
        <input
          type="file"
          accept=".xlsx"
          disabled={busy}
          onChange={(event) => {
            setFile(event.target.files?.[0]);
            setRows([]);
            setMasters([]);
            setErrors([]);
            setReviewed(false);
          }}
        />
      </Field>
      <Button
        disabled={!file || busy}
        onClick={async () => {
          setBusy(true);
          setErrors([]);
          try {
            if (file!.size > 20 * 1024 * 1024)
              throw new Error("Choose an Excel file smaller than 20 MB.");
            const bytes = await file!.arrayBuffer(),
              digest = await crypto.subtle.digest("SHA-256", bytes);
            setHash(
              [...new Uint8Array(digest)]
                .map((v) => v.toString(16).padStart(2, "0"))
                .join(""),
            );
            if (kind === "register") {
              const parsed = await parseRmRegister(bytes, master);
              setRows(parsed.rows);
              setIgnored(parsed.ignored);
              setReserved(
                await rmReservedNumbers(
                  actor,
                  parsed.rows.map((row) => row.analysisNo).filter(Boolean),
                ),
              );
              setErrors(
                parsed.rows.flatMap((row) =>
                  row.errors.map(
                    (error) => `${row.sheet}, row ${row.row}: ${error}`,
                  ),
                ),
              );
            } else {
              const parsed = await parseRmMasterWorkbook(bytes, master);
              setMasters(parsed.rows);
              setErrors(parsed.errors);
            }
          } catch (error) {
            setErrors([message(error)]);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Reading workbook…" : "Preview import"}
      </Button>
      {kind === "register" && (
        <p className="rm-scope-note">
          {rows.length} candidate deliveries · {reserved.size} analysis numbers
          already reserved · {ignored} blank/template rows ignored.{" "}
          {rows.length === 0 && ignored > 0
            ? "This workbook contains no deliveries to import."
            : ""}
        </p>
      )}
      {masters.length > 0 && (
        <p>
          {masters.length} master entries found. No approvals are inferred from
          Excel.
        </p>
      )}
      {errors.length > 0 && (
        <div className="callout danger" role="alert">
          <strong>Resolve these rows before confirmation.</strong>
          {errors.slice(0, 30).map((error, index) => (
            <p key={index}>{error}</p>
          ))}
        </div>
      )}
      {(rows.length > 0 || masters.length > 0) && (
        <div className="table-scroll rm-import-preview">
          <table className="data-table">
            <thead>
              <tr>
                <th>Source row / code</th>
                <th>Material / name</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {kind === "register"
                ? rows.slice(0, 100).map((row) => (
                    <tr key={`${row.sheet}-${row.row}`}>
                      <td>
                        {row.sheet}, {row.row}
                        <small>{row.analysisNo}</small>
                      </td>
                      <td>
                        {row.draft
                          ? master.materials.find(
                              (m) => m.id === row.draft?.materialId,
                            )?.name
                          : "Unmapped"}
                      </td>
                      <td>
                        {row.errors.join("; ") ||
                          (reserved.has(row.analysisNo)
                            ? "Analysis number already reserved — will be skipped without overwriting"
                            : "Ready for confirmation")}
                        {row.warnings?.map((warning) => (
                          <small key={warning}>{warning}</small>
                        ))}
                      </td>
                    </tr>
                  ))
                : masters.slice(0, 100).map((row) => (
                    <tr key={row.data.id}>
                      <td>{row.data.code}</td>
                      <td>{row.data.name}</td>
                      <td>
                        {row.kind === "supplier"
                          ? "Pending supplier approval"
                          : "Material mapping"}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      <label className="access-check">
        <input
          type="checkbox"
          checked={reviewed}
          onChange={(event) => setReviewed(event.target.checked)}
        />
        I reviewed the preview and authorize these historical entries / master
        definitions.
      </label>
      {progress && <p role="status">{progress}</p>}
      <div className="modal-actions">
        <Button disabled={busy} onClick={close}>
          Close
        </Button>
        <Button
          variant="primary"
          disabled={
            busy ||
            errors.length > 0 ||
            !reviewed ||
            !(kind === "register" ? rows.length : masters.length)
          }
          onClick={async () => {
            setBusy(true);
            setErrors([]);
            try {
              const entries =
                kind === "register"
                  ? rows.map((row) => ({
                      draft: row.draft,
                      historical: row.historical,
                    }))
                  : masters;
              let importedCount = 0,
                duplicateCount = 0;
              for (let offset = 0; offset < entries.length; offset += 200) {
                setProgress(
                  `Importing ${offset + 1}–${Math.min(offset + 200, entries.length)} of ${entries.length}`,
                );
                const response = await rmRequest<{
                  imported: number;
                  duplicates?: number;
                }>(
                  actor,
                  kind === "register" ? "import" : "import-masters",
                  {},
                  {
                    rows: entries.slice(offset, offset + 200),
                    hash,
                    name: file!.name,
                  },
                );
                importedCount += response.imported;
                duplicateCount += response.duplicates || 0;
              }
              saved(
                `${importedCount} entries imported; ${duplicateCount} reserved analysis numbers skipped.`,
              );
            } catch (error) {
              setErrors([message(error)]);
              setProgress(
                "Review the error before retrying. Historical numbers already imported are not overwritten.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Importing…" : "Confirm import"}
        </Button>
      </div>
    </Modal>
  );
}
