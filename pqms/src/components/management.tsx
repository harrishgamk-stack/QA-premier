"use client";
import { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  CircleAlert,
  Copy,
  Download,
  FileDown,
  Plus,
  Printer,
  QrCode,
  Settings2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import QRCode from "qrcode";
import {
  Actor,
  Lot,
  Ncr,
  Parameter,
  Specification,
  State,
  Sticker,
  packagingTypes,
} from "@/lib/model";
import { activeAttempt } from "@/lib/engine";
import { roleLabel } from "@/lib/module-access";
import { downloadBlob, exportCsv } from "@/lib/imports";
import {
  exportExcel,
  exportInspection,
  ReportKind,
  stickerPdf,
} from "@/lib/reports";
import { isLive, storageKey } from "@/lib/repository";
import { Badge, Button, Empty, Field, Modal, Select, StatusBadge } from "./ui";
import { formatDate, Run } from "./incoming";
import { ReportCharts, TrendChart, MixChart } from "./analytics";

export function SpecificationsPage({
  state,
  actor,
  run,
}: {
  state: State;
  actor: Actor;
  run: Run;
}) {
  const [selected, setSelected] = useState<Specification | undefined>(),
    [create, setCreate] = useState(false),
    [search, setSearch] = useState("");
  const editable = ["QA Manager", "QA Inspector"].includes(actor.role);
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">CONTROLLED QUALITY STANDARDS</div>
          <h1>Material specifications</h1>
          <p>
            Approved requirements, versioned independently from completed
            inspections.
          </p>
        </div>
        <Button
          variant="primary"
          disabled={!editable}
          onClick={() => {
            setSelected(undefined);
            setCreate(true);
          }}
        >
          <Plus size={16} />
          New specification
        </Button>
      </div>
      <div className="callout warning">
        All seeded limits are synthetic demonstration values. Company material
        specifications and QA-QP-G17 must be approved before production use.
      </div>
      <div className="panel">
        <div className="filter-bar">
          <input
            aria-label="Search specifications"
            className="wide-input"
            placeholder="Search material code, name or supplier…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Badge>
            {state.specs.filter((s) => s.status === "Approved").length} approved
          </Badge>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Material specification</th>
                <th>Supplier</th>
                <th>Revision</th>
                <th>Effective</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {state.specs
                .filter((s) =>
                  [s.code, s.name, s.supplier]
                    .join(" ")
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((s) => (
                  <tr key={s.id}>
                    <td>
                      <button
                        className="table-link"
                        onClick={() => setSelected(s)}
                      >
                        {s.name}
                      </button>
                      <small>
                        {s.code} · {s.category}{" "}
                        {s.synthetic ? "· Demo specification" : ""}
                      </small>
                    </td>
                    <td>{s.supplier}</td>
                    <td className="mono">
                      {String(s.revision).padStart(2, "0")}
                    </td>
                    <td>{formatDate(s.effective)}</td>
                    <td>
                      <StatusBadge status={s.status} />
                    </td>
                    <td>
                      <Button size="sm" onClick={() => setSelected(s)}>
                        View specification
                      </Button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
      {selected && !create && (
        <Modal
          open
          onOpenChange={() => setSelected(undefined)}
          title={selected.name}
          description={`${selected.code} · ${selected.supplier} · Revision ${selected.revision}`}
          wide
        >
          <div className="section-title">
            <StatusBadge
              status={
                state.specs.find((x) => x.id === selected.id)?.status ||
                selected.status
              }
            />
            <Badge>{selected.packagingType || "Raw material"}</Badge>
          </div>
          <div className="callout">{selected.reference}</div>
          <p>{selected.precautions}</p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Specification</th>
                  <th>Samples</th>
                  <th>Method / reference</th>
                </tr>
              </thead>
              <tbody>
                {selected.parameters.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.name}
                      <small>
                        {p.group} · {p.required ? "Required" : "Optional"}
                      </small>
                    </td>
                    <td>
                      {p.kind === "number"
                        ? `${p.min ?? "—"} to ${p.max ?? "—"} ${p.unit}`
                        : p.kind}
                    </td>
                    <td>{p.samples}</td>
                    <td>
                      {p.method}
                      <small>{p.reference}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="subtle">
            Prepared by {selected.author}.{" "}
            {selected.approvedBy &&
              `Approved by ${selected.approvedBy} on ${formatDate(selected.approvedAt || "")}.`}{" "}
            Pinned historical inspection versions are preserved when
            specifications change.
          </p>
          <div className="modal-actions">
            {["Approved", "Superseded"].includes(selected.status) && (
              <Button disabled={!editable} onClick={() => setCreate(true)}>
                <Copy size={16} />
                Create new revision
              </Button>
            )}
            {selected.status === "Draft" && (
              <Button disabled={!editable} onClick={() => setCreate(true)}>
                Edit draft
              </Button>
            )}
            {selected.status === "Draft" && (
              <Button
                variant="primary"
                disabled={!editable}
                onClick={async () => {
                  if (await run({ type: "submit-spec", id: selected.id }))
                    setSelected(undefined);
                }}
              >
                Submit for review
              </Button>
            )}
            {selected.status === "Pending review" && (
              <Button
                variant="primary"
                disabled={actor.role !== "QA Manager"}
                onClick={async () => {
                  if (await run({ type: "approve-spec", id: selected.id }))
                    setSelected(undefined);
                }}
              >
                <ShieldCheck size={16} />
                Approve specification
              </Button>
            )}
          </div>
        </Modal>
      )}
      {create && (
        <SpecEditor
          existing={selected}
          close={() => setCreate(false)}
          run={run}
        />
      )}
    </>
  );
}
function SpecEditor({
  existing,
  close,
  run,
}: {
  existing?: Specification;
  close: () => void;
  run: Run;
}) {
  const [parameters, setParameters] = useState<Parameter[]>(
      existing
        ? structuredClone(existing.parameters)
        : [
            {
              id: crypto.randomUUID(),
              name: "",
              group: "Laboratory",
              kind: "number",
              unit: "",
              required: true,
              samples: 1,
              method: "",
              reference: "",
            },
          ],
    ),
    [category, setCategory] = useState(existing?.category || "RM"),
    [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onOpenChange={close}
      title={
        existing
          ? existing.status === "Draft"
            ? "Edit draft specification"
            : "Create specification revision"
          : "New material specification"
      }
      description="Save as draft, submit for review, then obtain QA Manager approval."
      wide
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const data: Record<string, unknown> = Object.fromEntries(
            new FormData(e.currentTarget),
          );
          data.parameters = parameters;
          data.category = category;
          data.synthetic = false;
          setBusy(true);
          if (
            await run({
              type: existing
                ? existing.status === "Draft"
                  ? "update-spec"
                  : "revise-spec"
                : "create-spec",
              id: existing?.id,
              data,
            })
          )
            close();
          setBusy(false);
        }}
      >
        <div className="form-grid">
          <Field label="Material code">
            <input
              name="code"
              defaultValue={existing?.code}
              required
              readOnly={!!existing}
            />
          </Field>
          <Field label="Material name">
            <input name="name" defaultValue={existing?.name} required />
          </Field>
          <Field label="Supplier">
            <input
              name="supplier"
              defaultValue={existing?.supplier}
              required
              readOnly={!!existing}
            />
          </Field>
          <Field label="Category">
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as "RM" | "PM")}
            >
              <option>RM</option>
              <option>PM</option>
            </Select>
          </Field>
          {category === "PM" && (
            <Field label="Packaging type">
              <Select
                name="packagingType"
                defaultValue={existing?.packagingType}
              >
                {packagingTypes.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Effective date">
            <input
              type="date"
              name="effective"
              defaultValue={
                existing?.effective || new Date().toISOString().slice(0, 10)
              }
              required
            />
          </Field>
          <Field label="Approved source / document reference">
            <input
              name="reference"
              defaultValue={existing?.reference}
              required
            />
          </Field>
        </div>
        <Field label="Special precautions">
          <textarea name="precautions" defaultValue={existing?.precautions} />
        </Field>
        <div className="section-title">
          <h3>Inspection template</h3>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              setParameters([
                ...parameters,
                {
                  id: crypto.randomUUID(),
                  name: "",
                  group: category === "RM" ? "Laboratory" : "Variable",
                  kind: "number",
                  unit: "",
                  required: true,
                  samples: category === "RM" ? 1 : 10,
                  method: "",
                  reference: "",
                },
              ])
            }
          >
            <Plus size={15} />
            Add parameter
          </Button>
        </div>
        {parameters.map((p, i) => {
          const update = (change: Partial<Parameter>) =>
            setParameters(
              parameters.map((x, n) => (n === i ? { ...x, ...change } : x)),
            );
          return (
            <div className="parameter-editor" key={p.id}>
              <div className="form-grid">
                <Field label="Parameter name">
                  <input
                    value={p.name}
                    onChange={(e) => update({ name: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Test group">
                  <Select
                    value={p.group}
                    onChange={(e) =>
                      update({
                        group: e.target.value as Parameter["group"],
                        samples:
                          e.target.value === "Variable"
                            ? 10
                            : e.target.value === "Functional"
                              ? 5
                              : 1,
                      })
                    }
                  >
                    {["Laboratory", "Variable", "Functional"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Entry type">
                  <Select
                    value={p.kind}
                    onChange={(e) =>
                      update({ kind: e.target.value as Parameter["kind"] })
                    }
                  >
                    <option value="number">Numerical measurement</option>
                    <option value="text">Text comparison</option>
                    <option value="passfail">Pass / Fail</option>
                  </Select>
                </Field>
                <Field label="Number of samples">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={p.samples}
                    onChange={(e) =>
                      update({ samples: Number(e.target.value) })
                    }
                    required
                  />
                </Field>
                {p.kind === "number" && (
                  <>
                    <Field label="Minimum specification">
                      <input
                        type="number"
                        step="any"
                        value={p.min ?? ""}
                        onChange={(e) =>
                          update({
                            min:
                              e.target.value === ""
                                ? undefined
                                : Number(e.target.value),
                          })
                        }
                      />
                    </Field>
                    <Field label="Maximum specification">
                      <input
                        type="number"
                        step="any"
                        value={p.max ?? ""}
                        onChange={(e) =>
                          update({
                            max:
                              e.target.value === ""
                                ? undefined
                                : Number(e.target.value),
                          })
                        }
                      />
                    </Field>
                    <Field label="Unit">
                      <input
                        value={p.unit}
                        onChange={(e) => update({ unit: e.target.value })}
                      />
                    </Field>
                  </>
                )}
                <Field label="Inspection method">
                  <input
                    value={p.method}
                    onChange={(e) => update({ method: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Acceptance reference / risk assessment">
                  <input
                    value={p.reference}
                    onChange={(e) => update({ reference: e.target.value })}
                    required
                  />
                </Field>
              </div>
              <div className="actions between">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={p.required}
                    onChange={(e) => update({ required: e.target.checked })}
                  />
                  Mandatory parameter
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setParameters(parameters.filter((_, n) => n !== i))
                  }
                >
                  <Trash2 size={14} />
                  Remove
                </Button>
              </div>
            </div>
          );
        })}
        <div className="callout">
          Numerical acceptance checks every individual reading. PM defaults are
          10 variable and five functional samples; changes require a controlled
          risk assessment reference. Inserts and leaflets exclude functional
          testing.
        </div>
        <div className="modal-actions">
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy}>
            Save draft specification
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function NonconformancePage({
  state,
  actor,
  run,
  onOpen,
}: {
  state: State;
  actor: Actor;
  run: Run;
  onOpen: (l: Lot) => void;
}) {
  const [selected, setSelected] = useState<Ncr | undefined>(),
    [create, setCreate] = useState(false);
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">QA-QP-G11</div>
          <h1>Nonconformance</h1>
          <p>
            Contain issues, record corrective action, and preserve disposition
            history.
          </p>
        </div>
        <Button
          variant="primary"
          disabled={!["QA Manager", "QA Inspector"].includes(actor.role)}
          onClick={() => setCreate(true)}
        >
          <Plus size={16} />
          Raise nonconformance
        </Button>
      </div>
      <div className="callout">
        The full QA-QP-G11 procedure is pending. Detailed exception and
        corrective action workflows require QA management approval. Closing an
        NCR does not release material.
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h3>Nonconformance register</h3>
          <Badge>
            {state.ncrs.filter((n) => n.status !== "Closed").length} open cases
          </Badge>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>NCR / material</th>
                <th>Description</th>
                <th>Classification</th>
                <th>Responsible person</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {state.ncrs.map((n) => {
                const l = state.lots.find((l) => l.id === n.lotId)!;
                return (
                  <tr key={n.id}>
                    <td>
                      <button
                        className="table-link"
                        onClick={() => setSelected(n)}
                      >
                        {n.reference}
                      </button>
                      <small>{l?.name || "Restricted material"}</small>
                    </td>
                    <td className="description-cell">
                      {n.description}
                      <small>
                        {n.affected.toLocaleString()} {l?.uom} affected
                      </small>
                    </td>
                    <td>
                      <Badge
                        tone={n.classification === "Critical" ? "red" : "amber"}
                      >
                        {n.classification}
                      </Badge>
                    </td>
                    <td>{n.assigned}</td>
                    <td>
                      <StatusBadge status={n.status} />
                    </td>
                    <td>
                      <Button size="sm" onClick={() => setSelected(n)}>
                        View case
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!state.ncrs.length && (
          <Empty
            title="No nonconformance reports"
            description="New discrepancies and rejected inspections will appear here."
          />
        )}
      </section>
      {create && (
        <Modal
          open
          onOpenChange={setCreate}
          title="Raise nonconformance"
          description="The affected material will be quarantined immediately."
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                id = String(f.get("lotId")),
                data: Record<string, unknown> = Object.fromEntries(f);
              data.affected = Number(data.affected);
              if (await run({ type: "create-ncr", id, data })) setCreate(false);
            }}
          >
            <Field label="Affected material">
              <Select name="lotId">
                {state.lots
                  .filter((l) => !l.sap && !l.warehouse)
                  .map((l) => (
                    <option value={l.id} key={l.id}>
                      {l.name} / {l.grn} / {l.line}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Defect classification">
              <Select name="classification">
                <option>Major</option>
                <option>Critical</option>
                <option>Minor</option>
              </Select>
            </Field>
            <Field label="Description / containment reason">
              <textarea name="reason" required />
            </Field>
            <div className="form-grid">
              <Field label="Affected quantity">
                <input
                  type="number"
                  step="any"
                  min="0.000001"
                  name="affected"
                  required
                />
              </Field>
              <Field label="Responsible person">
                <input name="assigned" required defaultValue={actor.name} />
              </Field>
            </div>
            <div className="modal-actions">
              <Button variant="danger">Quarantine & create NCR</Button>
            </div>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal
          open
          onOpenChange={() => setSelected(undefined)}
          title={selected.reference}
          description={selected.description}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              if (await run({ type: "update-ncr", id: selected.id, data }))
                setSelected(undefined);
            }}
          >
            <StatusBadge status={selected.status} />
            <p>
              Affected quantity: {selected.affected.toLocaleString()}. Material
              remains {state.lots.find((l) => l.id === selected.lotId)?.status}.
            </p>
            <Field label="Responsible person">
              <input
                required
                name="assigned"
                defaultValue={selected.assigned}
                disabled={selected.status === "Closed"}
              />
            </Field>
            <Field label="Corrective action notes">
              <textarea
                required
                name="action"
                defaultValue={selected.action}
                disabled={selected.status === "Closed"}
              />
            </Field>
            <Field label="Resolution status">
              <Select
                name="status"
                defaultValue={selected.status}
                disabled={selected.status === "Closed"}
              >
                <option>In progress</option>
                <option>Closed</option>
              </Select>
            </Field>
            <Field label="Authorized NCR disposition / closure reason">
              <input
                name="disposition"
                defaultValue={selected.disposition}
                disabled={selected.status === "Closed"}
              />
            </Field>
            <div className="modal-actions">
              <Button
                type="button"
                onClick={() => {
                  const l = state.lots.find((l) => l.id === selected.lotId);
                  setSelected(undefined);
                  if (l) onOpen(l);
                }}
              >
                View material
              </Button>
              <Button
                variant="primary"
                disabled={
                  selected.status === "Closed" ||
                  !["QA Manager", "QA Inspector"].includes(actor.role)
                }
              >
                Save case
              </Button>
            </div>
            <p className="subtle">
              QA Manager authorization is required for closure.{" "}
              {selected.closedBy &&
                `Closed by ${selected.closedBy} on ${formatDate(selected.closedAt || "")}.`}
            </p>
          </form>
        </Modal>
      )}
    </>
  );
}
export function StickersPage({
  state,
  lots,
  actor,
  run,
  notify,
}: {
  state: State;
  lots: Lot[];
  actor: Actor;
  run: Run;
  notify: (m: string, error?: boolean) => void;
}) {
  const [lotId, setLotId] = useState(
      lots.find((l) => l.status === "Approved" && !l.sap)?.id || "",
    ),
    [count, setCount] = useState(1),
    [unit, setUnit] = useState("Pallet"),
    [reason, setReason] = useState(""),
    [qr, setQr] = useState(""),
    [busy, setBusy] = useState(false);
  const lot = state.lots.find((l) => l.id === lotId),
    stickers = state.stickers.filter((s) => s.lotId === lotId);
  const active = stickers.filter((s) => !s.voidedAt);
  const canIssue = ["QA Manager", "QA Inspector"].includes(actor.role);
  useEffect(() => {
    if (active[0])
      QRCode.toDataURL(
        `${window.location.origin}/?${new URLSearchParams(window.location.search).get("demo") === "1" ? "demo=1&" : ""}trace=${encodeURIComponent(active[0].reference)}`,
        { margin: 0, width: 160 },
      ).then(setQr);
    else setQr("");
  }, [active[0]?.reference]);
  const print = async (items: Sticker[]) => {
    if (!lot) return;
    setBusy(true);
    try {
      if (
        !(await run({
          type: "print-stickers",
          id: lot.id,
          data: { ids: items.map((item) => item.id), reason },
        }))
      ) {
        setBusy(false);
        return;
      }
      const doc = await stickerPdf(
        lot,
        items,
        state.settings.stickerWidth,
        state.settings.stickerHeight,
      );
      doc.save(`PQMS-stickers-${lot.grn}.pdf`);
      notify(`${items.length} sticker(s) exported. Print history recorded.`);
    } catch (e) {
      notify((e as Error).message, true);
    }
    setBusy(false);
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">IDENTIFICATION & TRACEABILITY</div>
          <h1>Approved sticker management</h1>
          <p>Issue, print, and track controlled material labels.</p>
        </div>
        <Badge tone="green">
          {state.stickers.filter((s) => !s.voidedAt).length} active stickers
        </Badge>
      </div>
      <div className="sticker-layout">
        <section className="panel">
          <div className="panel-heading">
            <h3>Issue approved stickers</h3>
            <QrCode size={20} />
          </div>
          <div className="panel-body">
            <Field label="Approved material">
              <Select value={lotId} onChange={(e) => setLotId(e.target.value)}>
                <option value="">Select a material</option>
                {lots
                  .filter((l) => l.status === "Approved")
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} / {l.grn} / {l.line}
                    </option>
                  ))}
              </Select>
            </Field>
            <div className="form-grid">
              <Field label="Number of labels">
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </Field>
              <Field label="Application unit">
                <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
                  {["Drum", "Bag", "Bottle", "Pallet", "Box"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Additional issuance / reprint reason">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Required for additional issuance and controlled reprinting"
              />
            </Field>
            <div className="callout">
              Issue labels for every applicable container, pallet or box.
              Confirm physical sticker application in the material’s release
              workflow.
            </div>
            <Button
              variant="primary"
              disabled={!canIssue || !lot || !!lot.sap || !!lot.warehouse}
              onClick={() =>
                run({
                  type: "issue-stickers",
                  id: lotId,
                  data: { count, unit, reason },
                })
              }
            >
              <Plus size={16} />
              Issue approved labels
            </Button>
          </div>
        </section>
        <section className="panel sticker-preview-panel">
          <div className="panel-heading">
            <h3>Print preview</h3>
            <span>
              {state.settings.stickerWidth} × {state.settings.stickerHeight} mm
            </span>
          </div>
          <div className="sticker-preview-wrap">
            <div className="sticker-preview">
              <div className="sticker-brand">PREMIER CENTRE GROUP</div>
              <strong className="sticker-approved">APPROVED</strong>
              <h4>{lot?.name || "Choose an approved material"}</h4>
              <div className="sticker-details">
                <div>
                  <p>
                    {lot?.code || "Material code"} · {lot?.plant || "Plant"}
                  </p>
                  <p>
                    GRN {lot?.grn || "—"} / {lot?.line || "—"}
                  </p>
                  <p>Batch {lot?.batch || "—"}</p>
                  <p>
                    Approved{" "}
                    {lot?.approvedAt ? formatDate(lot.approvedAt) : "—"}
                  </p>
                  <p>By {lot?.approvedBy || "—"}</p>
                  <p>Retest {lot?.expires || "N/A"}</p>
                  <b>{active[0]?.reference || "Reference on issuance"}</b>
                </div>
                {qr ? (
                  <img src={qr} alt="Sticker traceability QR code" />
                ) : (
                  <QrCode size={76} strokeWidth={1} />
                )}
              </div>
              <div className="demo-sticker">
                {isLive
                  ? "CONTROLLED APPROVED LABEL"
                  : "DEMONSTRATION — NOT FOR MATERIAL RELEASE"}
              </div>
            </div>
          </div>
          <div className="panel-body">
            <Button
              disabled={!canIssue || !active.length || busy}
              onClick={() => print(active)}
            >
              <Printer size={16} />
              {busy
                ? "Preparing labels…"
                : `Export ${active.length} active label(s) to PDF`}
            </Button>
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h3>Issuance & print history</h3>
          <Badge>{stickers.length} labels for selected lot</Badge>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Unique sticker reference</th>
                <th>Issued by</th>
                <th>Issued date</th>
                <th>Prints</th>
                <th>Status</th>
                <th>Controls</th>
              </tr>
            </thead>
            <tbody>
              {stickers.map((st) => (
                <tr key={st.id}>
                  <td className="mono">
                    {st.reference}
                    <small>
                      {st.unit} {st.replaces && `· Replaces ${st.replaces}`}
                    </small>
                  </td>
                  <td>{st.issuedBy}</td>
                  <td>{formatDate(st.issuedAt)}</td>
                  <td>{st.prints.length}</td>
                  <td>
                    <StatusBadge status={st.voidedAt ? "Voided" : "Active"} />
                    {st.voidReason && <small>{st.voidReason}</small>}
                  </td>
                  <td>
                    <div className="actions">
                      <Button
                        size="sm"
                        disabled={!!st.voidedAt || !canIssue || busy}
                        onClick={() => print([st])}
                      >
                        {st.prints.length ? "Reprint PDF" : "Print PDF"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={
                          !!st.voidedAt ||
                          actor.role !== "QA Manager" ||
                          !!lot?.sap
                        }
                        onClick={() =>
                          run({
                            type: "void-sticker",
                            id: st.id,
                            data: { reason },
                          })
                        }
                      >
                        Void
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!stickers.length && (
          <Empty
            title="No labels issued"
            description="Select an approved lot and issue its controlled stickers."
          />
        )}
      </section>
    </>
  );
}
export function ReportsPage({
  state,
  lots,
  notify,
}: {
  state: State;
  lots: Lot[];
  notify: (m: string, error?: boolean) => void;
}) {
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [kind, setKind] = useState<ReportKind>("Master report"),
    [lotId, setLotId] = useState(lots[0]?.id || ""),
    [special, setSpecial] = useState("All records");
  let selected = lots.filter(
    (l) => (!from || l.received >= from) && (!to || l.received <= to),
  );
  if (special === "Quarantine report")
    selected = selected.filter((l) => l.status === "Quarantined");
  if (special === "Rejection analysis")
    selected = selected.filter((l) => l.status === "Rejected");
  if (special === "Retest report")
    selected = selected.filter(
      (l) => l.attempts.length > 1 || l.status === "Re-sampling",
    );
  if (special === "Sticker issuance history")
    selected = selected.filter((l) =>
      state.stickers.some((s) => s.lotId === l.id),
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">QUALITY INTELLIGENCE</div>
          <h1>Reports & analytics</h1>
          <p>
            Calculated from the current workspace records and selected received
            dates.
          </p>
        </div>
        <div className="actions">
          <Button onClick={() => exportCsv(selected)}>
            <Download size={16} />
            CSV
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              exportExcel(state, selected).catch((e) => notify(e.message, true))
            }
          >
            <FileDown size={16} />
            Export Excel
          </Button>
        </div>
      </div>
      <section className="panel">
        <div className="filter-bar">
          <Field label="Received from">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Field>
          <Field label="Received to">
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </Field>
          <Field label="Report view">
            <Select
              value={special}
              onChange={(e) => setSpecial(e.target.value)}
            >
              {[
                "All records",
                "Monthly QA inspection summary",
                "Supplier quality performance",
                "Rejection analysis",
                "Quarantine report",
                "Sticker issuance history",
                "Retest report",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Badge>{selected.length} inspection lots</Badge>
        </div>
      </section>
      <div className="analytics-row">
        <section className="panel">
          <div className="panel-heading">
            <h3>Monthly acceptance & rejection</h3>
            <span>By received month</span>
          </div>
          <div className="chart">
            <TrendChart lots={selected} />
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h3>Incoming material mix</h3>
          </div>
          <MixChart lots={selected} />
        </section>
      </div>
      <ReportCharts lots={selected} state={state} />
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Controlled inspection reports</h3>
            <p>Digital working copies · company layout approval pending</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="form-grid">
            <Field label="Material inspection">
              <Select value={lotId} onChange={(e) => setLotId(e.target.value)}>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} / {l.grn} / {l.line}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Report form">
              <Select
                value={kind}
                onChange={(e) => setKind(e.target.value as ReportKind)}
              >
                {[
                  "Master report",
                  "Attribute inspection",
                  "Variable testing",
                  "Functional testing",
                  "Traceability history",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Button
            disabled={!lots.find((l) => l.id === lotId)}
            onClick={() => {
              const l = lots.find((l) => l.id === lotId);
              if (l) exportInspection(l, kind, state);
            }}
          >
            <FileDown size={16} />
            Download PDF report
          </Button>
          <p className="subtle">
            Packaging inspection records are retained for at least three years.
            Controlled records have no permanent-delete action.
          </p>
        </div>
      </section>
    </>
  );
}
export function AdminPage({
  state,
  actor,
  run,
  notify,
}: {
  state: State;
  actor: Actor;
  run: Run;
  notify: (m: string, error?: boolean) => void;
}) {
  const [tab, setTab] = useState("Configuration"),
    [add, setAdd] = useState(false);
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">SYSTEM GOVERNANCE</div>
          <h1>Administration</h1>
          <p>
            Configuration, approved sampling references, permissions, and audit
            history.
          </p>
        </div>
        <Badge tone={isLive ? "green" : "amber"}>
          {isLive ? "Supabase connected" : "Database setup deferred"}
        </Badge>
      </div>
      <div className="tabs">
        {[
          "Configuration",
          "Sampling references",
          "Roles & access",
          "Audit history",
        ].map((x) => (
          <button
            key={x}
            className={tab === x ? "active" : ""}
            onClick={() => setTab(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === "Configuration" ? (
        <div className="admin-grid">
          <section className="panel">
            <div className="panel-heading">
              <h3>Workspace configuration</h3>
              <Settings2 size={19} />
            </div>
            <form
              className="panel-body"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                await run({
                  type: "settings",
                  data: {
                    overdueDays: Number(f.get("overdueDays")),
                    stickerWidth: Number(f.get("stickerWidth")),
                    stickerHeight: Number(f.get("stickerHeight")),
                  },
                });
              }}
            >
              <Field
                label="Overdue inspection threshold (days)"
                hint="Demonstration setting. Confirm the operational SLA with QA management."
              >
                <input
                  type="number"
                  name="overdueDays"
                  min="1"
                  defaultValue={state.settings.overdueDays}
                />
              </Field>
              <div className="form-grid">
                <Field label="Sticker width (mm)">
                  <input
                    type="number"
                    name="stickerWidth"
                    min="80"
                    defaultValue={state.settings.stickerWidth}
                  />
                </Field>
                <Field label="Sticker height (mm)">
                  <input
                    type="number"
                    name="stickerHeight"
                    min="65"
                    defaultValue={state.settings.stickerHeight}
                  />
                </Field>
              </div>
              <Button
                variant="primary"
                disabled={actor.role !== "Administrator"}
              >
                Save configuration
              </Button>
            </form>
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h3>Deployment readiness</h3>
              <ShieldCheck size={19} />
            </div>
            <div className="panel-body">
              <div className="readiness-row">
                <span>Database & production sign-in</span>
                <Badge tone={isLive ? "green" : "amber"}>
                  {isLive ? "Connected" : "Prepared for later"}
                </Badge>
              </div>
              <div className="readiness-row">
                <span>SAP integration</span>
                <Badge>Manual confirmation only</Badge>
              </div>
              <div className="readiness-row">
                <span>AI QA assistant</span>
                <Badge>Disabled</Badge>
              </div>
              <div className="readiness-row">
                <span>Approved AQL references</span>
                <Badge tone={state.plans.length ? "green" : "amber"}>
                  {state.plans.length} configured
                </Badge>
              </div>
              <p className="subtle">
                Production setup instructions, migrations, role grants, backup
                guidance and QA sign-off requirements are included in the source
                project.
              </p>
              {!isLive && (
                <Button
                  onClick={() => {
                    const raw = localStorage.getItem(storageKey);
                    if (raw)
                      downloadBlob(
                        new Blob([raw], { type: "application/json" }),
                        "PQMS-demo-backup.json",
                      );
                  }}
                >
                  <Download size={16} />
                  Back up demo workspace
                </Button>
              )}
            </div>
          </section>
        </div>
      ) : tab === "Sampling references" ? (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>ISO 2859-1 approved reference library</h3>
              <p>Single sampling · Normal · S-4 · AQL 1.0 / 2.5 / 4.0</p>
            </div>
            <Button
              disabled={actor.role !== "QA Manager"}
              onClick={() => setAdd(true)}
            >
              <Plus size={16} />
              Add controlled reference
            </Button>
          </div>
          <div className="callout warning panel-callout">
            The supplied Appendix 6.6 is blank. No ISO sample sizes or Ac/Re
            numbers have been prefilled. Only use your authorized, approved
            reference.
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Lot range</th>
                  <th>Code / samples</th>
                  <th>Critical Ac / Re</th>
                  <th>Major Ac / Re</th>
                  <th>Minor Ac / Re</th>
                  <th>Approved source</th>
                </tr>
              </thead>
              <tbody>
                {state.plans.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.minLot}–{p.maxLot}
                    </td>
                    <td>
                      {p.code} / {p.samples}
                    </td>
                    <td>
                      {p.criticalAc} / {p.criticalRe}
                    </td>
                    <td>
                      {p.majorAc} / {p.majorRe}
                    </td>
                    <td>
                      {p.minorAc} / {p.minorRe}
                    </td>
                    <td>
                      {p.reference}
                      <small>
                        {p.approvedBy} · {formatDate(p.approvedAt)}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!state.plans.length && (
            <Empty
              title="Approved sampling reference required"
              description="Attribute acceptance remains blocked until the authorized QA reference is configured."
            />
          )}
        </section>
      ) : tab === "Roles & access" ? (
        <section className="panel">
          <div className="panel-heading">
            <h3>Role permissions</h3>
          </div>
          <div className="panel-body">
            <div className="callout">
              {isLive
                ? "Live roles and plant grants are loaded from protected Supabase profiles. Administrators provision accounts using the deployment runbook."
                : "The role switcher simulates department permissions for demonstration. Production users receive server-managed roles and plant access through Supabase."}
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Authorized responsibilities</th>
                </tr>
              </thead>
              <tbody>
                {[
                  [
                    "System Administrator",
                    "User provisioning, access permissions, configuration; no QA approval powers",
                  ],
                  [
                    "QA Manager / Assistant Manager",
                    "Specifications, approved sampling references, testing, disposition, exceptional authorizations, NCR closure",
                  ],
                  [
                    "QA Inspector / Executive",
                    "Document verification, tests, routine disposition, sticker issuance",
                  ],
                  [
                    "Laboratory",
                    "Assigned inspection result entry and evidence",
                  ],
                  [
                    "Warehouse",
                    "GRN registration, SAP export import, manual SAP release and warehouse acknowledgment",
                  ],
                  [
                    "Plant Manager",
                    "Read-only dashboard, reports and material readiness",
                  ],
                ].map(([role, scope]) => (
                  <tr key={role}>
                    <td>
                      <strong>{role}</strong>
                    </td>
                    <td>{scope}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="subtle">
              Plant A and Plant C are separate access scopes. Production writes
              are validated by the backend with account permissions and
              optimistic concurrency; database access is restricted by RLS.
            </p>
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="panel-heading">
            <h3>Append-only audit history</h3>
            <Badge>{state.audit.length} events</Badge>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Account / role</th>
                  <th>Timestamp (Malaysia)</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {state.audit.slice(0, 100).map((a) => (
                  <tr key={a.id}>
                    <td>
                      {a.action.replaceAll("-", " ")}
                      <details>
                        <summary>Before / after values</summary>
                        <pre>
                          {JSON.stringify(
                            { before: a.before, after: a.after },
                            null,
                            2,
                          )}
                        </pre>
                      </details>
                    </td>
                    <td>
                      {a.actor}
                      <small>{roleLabel(a.role)}</small>
                    </td>
                    <td>
                      {new Date(a.at).toLocaleString("en-GB", {
                        timeZone: "Asia/Kuala_Lumpur",
                      })}
                    </td>
                    <td className="description-cell">{a.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {add && (
        <Modal
          open
          onOpenChange={setAdd}
          title="Add approved sampling reference"
          description="Enter values from your authorized ISO reference. This is a controlled QA Manager action."
          wide
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                data: Record<string, unknown> = {};
              for (const [key, value] of f)
                data[key] = ["code", "reference"].includes(key)
                  ? String(value)
                  : Number(value);
              if (await run({ type: "add-aql", data })) setAdd(false);
            }}
          >
            <div className="form-grid">
              {[
                ["minLot", "Minimum lot size"],
                ["maxLot", "Maximum lot size"],
                ["code", "Sample size code letter"],
                ["samples", "Sample size"],
                ["criticalAc", "Critical Ac"],
                ["criticalRe", "Critical Re"],
                ["majorAc", "Major Ac"],
                ["majorRe", "Major Re"],
                ["minorAc", "Minor Ac"],
                ["minorRe", "Minor Re"],
              ].map(([key, label]) => (
                <Field label={label} key={key}>
                  <input
                    name={key}
                    required
                    type={key === "code" ? "text" : "number"}
                    min={key.endsWith("Ac") ? 0 : 1}
                    step={1}
                  />
                </Field>
              ))}
            </div>
            <Field label="Approved ISO source, edition and QA authorization reference">
              <input name="reference" required />
            </Field>
            <div className="modal-actions">
              <Button variant="primary">Save approved reference</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
