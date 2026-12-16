"use client";
import { useMemo, useState } from "react";
import {
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Upload,
  Check,
  AlertCircle,
} from "lucide-react";
import {
  Actor,
  Command,
  Lot,
  State,
  packagingTypes,
  statuses,
} from "@/lib/model";
import {
  defaultMapping,
  downloadTemplate,
  fieldLabels,
  importFields,
  previewImport,
  readImport,
} from "@/lib/imports";
import { Button, Badge, Empty, Field, Modal, Select, StatusBadge } from "./ui";
export type Run = (command: Command) => Promise<boolean>;
export function formatDate(value: string) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kuala_Lumpur",
  });
}
export function age(lot: Lot) {
  return Math.max(
    0,
    Math.floor((Date.now() - Date.parse(lot.received)) / 86400000),
  );
}
export function LotTable({
  lots,
  onOpen,
  compact = false,
}: {
  lots: Lot[];
  onOpen: (l: Lot) => void;
  compact?: boolean;
}) {
  return lots.length ? (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>Material / GRN</th>
            {!compact && <th>Supplier / batch</th>}
            <th>Plant</th>
            <th>Status</th>
            {!compact && <th>Received / aging</th>}
            <th className="right">Action</th>
          </tr>
        </thead>
        <tbody>
          {lots.map((l) => (
            <tr key={l.id}>
              <td>
                <div className="material-cell">
                  <span
                    className={`material-icon ${l.category === "RM" ? "rm" : "pm"}`}
                  >
                    <span>{l.category}</span>
                  </span>
                  <div>
                    <button className="table-link" onClick={() => onOpen(l)}>
                      {l.name}
                    </button>
                    <small>
                      {l.grn}{" "}
                      <span className="muted">
                        / {l.line} · {l.code}
                      </span>
                    </small>
                  </div>
                </div>
              </td>
              {!compact && (
                <td>
                  <span>{l.supplier}</span>
                  <small className="mono">{l.batch}</small>
                </td>
              )}
              <td>
                <span className="plant-label">{l.plant}</span>
              </td>
              <td>
                <StatusBadge
                  status={
                    l.warehouse
                      ? "Released"
                      : l.sap
                        ? "SAP confirmed"
                        : l.status
                  }
                />
                {l.priority !== "Normal" && (
                  <small className="priority-label">
                    {l.priority} priority
                  </small>
                )}
              </td>
              {!compact && (
                <td>
                  {formatDate(l.received)}
                  <small>
                    {age(l)} day{age(l) !== 1 ? "s" : ""} since receipt
                  </small>
                </td>
              )}
              <td className="right">
                <Button size="sm" onClick={() => onOpen(l)}>
                  {l.status === "Document verification"
                    ? "Verify"
                    : l.status === "Awaiting review"
                      ? "Review"
                      : l.status === "Approved"
                        ? "View"
                        : "Inspect"}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty
      title="No matching materials"
      description="Try another search or register an incoming material."
    />
  );
}
export function IncomingPage({
  lots,
  title,
  onOpen,
  onRegister,
  onImport,
  canReceive = true,
}: {
  lots: Lot[];
  title: string;
  onOpen: (l: Lot) => void;
  onRegister: () => void;
  onImport: () => void;
  canReceive?: boolean;
}) {
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All categories"),
    [status, setStatus] = useState("All statuses"),
    [assigned, setAssigned] = useState("All personnel");
  const filtered = lots.filter(
    (l) =>
      [l.grn, l.batch, l.name, l.code, l.supplier]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (category === "All categories" || l.category === category) &&
      (status === "All statuses" || l.status === status) &&
      (assigned === "All personnel" ||
        (assigned === "Unassigned" ? !l.assigned : l.assigned === assigned)),
  );
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 10)),
    current = Math.min(page, pageCount);
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">INCOMING QUALITY CONTROL</div>
          <h1>{title}</h1>
          <p>Every receipt, every batch. One controlled quality journey.</p>
        </div>
        <div className="actions">
          <Button disabled={!canReceive} onClick={onImport}>
            <Upload size={16} />
            Import SAP export
          </Button>
          <Button variant="primary" disabled={!canReceive} onClick={onRegister}>
            <Plus size={17} />
            Register material
          </Button>
        </div>
      </div>
      <div className="queue-summary">
        {[
          "All incoming",
          "Document verification",
          "Pending testing",
          "Testing in progress",
          "Awaiting review",
        ].map((x) => (
          <button
            key={x}
            className={
              status === x ||
              (status === "All statuses" && x === "All incoming")
                ? "selected"
                : ""
            }
            onClick={() => {
              setStatus(x === "All incoming" ? "All statuses" : x);
              setPage(1);
            }}
          >
            {x}
            <span>
              {x === "All incoming"
                ? lots.length
                : lots.filter((l) => l.status === x).length}
            </span>
          </button>
        ))}
      </div>
      <section className="panel">
        <div className="filter-bar">
          <div className="search-input">
            <Search size={17} />
            <input
              aria-label="Search incoming materials"
              placeholder="Search GRN, batch, material or supplier…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            aria-label="Category filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {["All categories", "RM", "PM"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
          <Select
            aria-label="Status filter"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {["All statuses", ...statuses].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
          <Select
            aria-label="Assigned personnel filter"
            value={assigned}
            onChange={(e) => setAssigned(e.target.value)}
          >
            <option>All personnel</option>
            <option>Unassigned</option>
            {[...new Set(lots.map((l) => l.assigned).filter(Boolean))].map(
              (x) => (
                <option key={x} value={x}>
                  {x === "demo-1"
                    ? "QA Inspector"
                    : x === "demo-2"
                      ? "Lab Analyst"
                      : x}
                </option>
              ),
            )}
          </Select>
        </div>
        <LotTable
          lots={filtered.slice((current - 1) * 10, current * 10)}
          onOpen={onOpen}
        />
        <div className="table-footer">
          <span>
            Showing {filtered.length ? (current - 1) * 10 + 1 : 0}–
            {Math.min(current * 10, filtered.length)} of {filtered.length}{" "}
            materials
          </span>
          <div className="actions">
            <Button
              size="sm"
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
            >
              Previous
            </Button>
            <span>
              {current} / {pageCount}
            </span>
            <Button
              size="sm"
              disabled={current === pageCount}
              onClick={() => setPage(current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
export function RegisterDialog({
  open,
  close,
  run,
}: {
  open: boolean;
  close: () => void;
  run: Run;
}) {
  const [category, setCategory] = useState("RM"),
    [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      data: Record<string, unknown> = Object.fromEntries(f);
    data.category = category;
    data.quantity = Number(data.quantity);
    data.coa = f.has("coa");
    data.sds = f.has("sds");
    setBusy(true);
    if (await run({ type: "register", data })) close();
    setBusy(false);
  };
  return (
    <Modal
      open={open}
      onOpenChange={(v) => !v && close()}
      title="Register incoming material"
      description="One record per GRN line and supplier batch. Inspection tasks are created automatically."
      wide
    >
      <form onSubmit={submit}>
        <div className="form-grid">
          <Field label="GRN number *">
            <input name="grn" required placeholder="e.g. 5000014520" />
          </Field>
          <Field label="Material line *">
            <input name="line" required placeholder="e.g. 10" />
          </Field>
          <Field label="Material category">
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option>RM</option>
              <option>PM</option>
            </Select>
          </Field>
          <Field label="Plant">
            <Select name="plant">
              <option>Plant A</option>
              <option>Plant C</option>
            </Select>
          </Field>
          <Field label="Material code *">
            <input required name="code" placeholder="RM-1001" />
          </Field>
          <Field label="Material name *">
            <input required name="name" />
          </Field>
          <Field label="Supplier *">
            <input required name="supplier" />
          </Field>
          <Field label="Supplier batch / lot *">
            <input required name="batch" />
          </Field>
          <Field label="Delivery order *">
            <input required name="deliveryOrder" />
          </Field>
          <Field label="Purchase order">
            <input name="po" />
          </Field>
          <Field label="Quantity received *">
            <input
              required
              type="number"
              name="quantity"
              min="0.000001"
              step="any"
            />
          </Field>
          <Field label="Unit of measurement *">
            <input
              name="uom"
              required
              defaultValue={category === "RM" ? "kg" : "pcs"}
            />
          </Field>
          <Field label="Received date *">
            <input
              required
              type="date"
              name="received"
              defaultValue={new Date().toISOString().slice(0, 10)}
            />
          </Field>
          <Field label="Manufacturing date">
            <input type="date" name="manufactured" />
          </Field>
          <Field label="Expiry / retest date">
            <input type="date" name="expires" />
          </Field>
          <Field label="Priority">
            <Select name="priority">
              <option>Normal</option>
              <option>High</option>
              <option>Urgent</option>
            </Select>
          </Field>
          {category === "PM" && (
            <Field label="Packaging type">
              <Select name="packagingType">
                {packagingTypes.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <div className="check-row">
          <label>
            <input type="checkbox" name="coa" />
            COA / COC available
          </label>
          <label>
            <input type="checkbox" name="sds" />
            SDS required
          </label>
        </div>
        <div className="callout">
          Registration records receipt only. QA must verify documents and an
          approved specification before testing.
        </div>
        <div className="modal-actions">
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy}>
            {busy ? "Registering…" : "Create inspection task"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function ImportDialog({
  open,
  close,
  state,
  actor,
  run,
}: {
  open: boolean;
  close: () => void;
  state: State;
  actor: Actor;
  run: Run;
}) {
  const [rows, setRows] = useState<string[][]>([]),
    [mapping, setMapping] = useState<Record<string, number>>({}),
    [name, setName] = useState(""),
    [error, setError] = useState(""),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false);
  const preview = useMemo(
    () => previewImport(rows.slice(1), mapping, state, actor),
    [rows, mapping, state, actor],
  );
  const ready = preview.filter((x) => x.status === "Ready"),
    invalid = preview.filter((x) => x.status === "Invalid"),
    duplicates = preview.filter((x) => x.status === "Duplicate");
  async function upload(file?: File) {
    if (!file) return;
    setError("");
    try {
      const parsed = await readImport(file);
      if (!parsed.length) throw new Error("File is empty.");
      if (new Set(parsed[0]).size !== parsed[0].length)
        throw new Error("Column headers must be unique.");
      setRows(parsed);
      setMapping(defaultMapping(parsed[0]));
      setName(file.name);
      setStep(1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Modal
      open={open}
      onOpenChange={(v) => !v && close()}
      title="Import incoming materials"
      description="SAP export upload only. This does not connect to SAP or confirm any release."
      wide
    >
      <div className="step-tabs">
        {["Upload file", "Map columns", "Review & import"].map((x, i) => (
          <button
            key={x}
            disabled={i > 0 && !rows.length}
            className={step === i ? "active" : ""}
            onClick={() => setStep(i)}
          >
            <span>{i + 1}</span>
            {x}
          </button>
        ))}
      </div>
      {error && <div className="callout danger">{error}</div>}
      {step === 0 ? (
        <>
          <label className="upload-zone">
            <FileSpreadsheet size={38} />
            <strong>Choose an Excel or CSV export</strong>
            <span>First worksheet · up to 2,000 rows · 10 MB maximum</span>
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
          <Button onClick={downloadTemplate}>
            <Download size={16} />
            Download import template
          </Button>
        </>
      ) : step === 1 ? (
        <>
          <p className="subtle">
            Map each field to a column in <strong>{name}</strong>. GRN, line and
            batch remain separate identifiers.
          </p>
          <div className="mapping-grid">
            {importFields.map((f) => (
              <Field key={f} label={fieldLabels[f]}>
                <Select
                  value={mapping[f] ?? -1}
                  onChange={(e) =>
                    setMapping({ ...mapping, [f]: Number(e.target.value) })
                  }
                >
                  <option value={-1}>Not mapped</option>
                  {rows[0].map((h, i) => (
                    <option value={i} key={i}>
                      {h}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          <div className="modal-actions">
            <Button variant="primary" onClick={() => setStep(2)}>
              Preview records
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="import-summary">
            <Badge tone="green">{ready.length} ready</Badge>
            <Badge tone="amber">{duplicates.length} duplicates skipped</Badge>
            <Badge tone="red">{invalid.length} invalid</Badge>
          </div>
          <div className="table-scroll import-preview">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>GRN / line</th>
                  <th>Material</th>
                  <th>Status</th>
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((x) => (
                  <tr key={x.index}>
                    <td>{x.index}</td>
                    <td>
                      {String(x.data.grn)} / {String(x.data.line)}
                    </td>
                    <td>{String(x.data.name)}</td>
                    <td>
                      <StatusBadge status={x.status} />
                    </td>
                    <td>{x.error || "Receipt and batch are valid"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {invalid.length > 0 && (
            <div className="callout warning">
              Fix invalid rows in the source file and upload again. No records
              will be imported while validation errors remain.
            </div>
          )}
          <div className="modal-actions">
            <Button onClick={() => setStep(0)}>Choose another file</Button>
            <Button
              variant="primary"
              disabled={!ready.length || invalid.length > 0 || busy}
              onClick={async () => {
                setBusy(true);
                if (
                  await run({
                    type: "import",
                    data: {
                      rows: rows.slice(1).map((_, i) => preview[i].data),
                      name,
                    },
                  })
                ) {
                  close();
                  setRows([]);
                  setStep(0);
                }
                setBusy(false);
              }}
            >
              {busy ? "Importing…" : `Import ${ready.length} materials`}
            </Button>
          </div>
        </>
      )}
      {state.imports.length > 0 && (
        <details className="import-history">
          <summary>Successful import history ({state.imports.length})</summary>
          {state.imports.map((b) => (
            <p key={b.id}>
              <b>{b.name}</b> · {b.imported} imported · {b.duplicates}{" "}
              duplicate(s) · {b.by} · {formatDate(b.at)}
            </p>
          ))}
        </details>
      )}
    </Modal>
  );
}
