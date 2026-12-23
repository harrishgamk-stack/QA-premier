"use client";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  CircleCheck,
  Clock3,
  FileDown,
  FileText,
  FlaskConical,
  PackageCheck,
  Paperclip,
  Plus,
  Printer,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Actor,
  Defect,
  Lot,
  Reading,
  State,
  demoActors,
  defectCategories,
} from "@/lib/model";
import {
  activeAttempt,
  currentSpec,
  evaluate,
  measurementSummary,
} from "@/lib/engine";
import { hasIncomingMaterialsAccess } from "@/lib/module-access";
import { isLive, openFile, saveFile } from "@/lib/repository";
import { exportInspection, type ReportKind } from "@/lib/reports";
import { Badge, Button, Empty, Field, Modal, Select, StatusBadge } from "./ui";
import { formatDate, Run } from "./incoming";

export function LotDialog({
  lot,
  state,
  actor,
  close,
  run,
  notify,
}: {
  lot: Lot | undefined;
  state: State;
  actor: Actor;
  close: () => void;
  run: Run;
  notify: (message: string, error?: boolean) => void;
}) {
  const [tab, setTab] = useState("Documents");
  if (!lot) return null;
  const a = activeAttempt(lot);
  const stages = [
    "Received",
    "Documents",
    "Sampling",
    "Testing",
    "Review",
    "Disposition",
    "Sticker",
    "SAP release",
    "Warehouse",
  ];
  const progress = lot.warehouse
    ? 8
    : lot.sap
      ? 7
      : lot.stickerAppliedAt
        ? 6
        : lot.status === "Approved"
          ? 5
          : lot.status === "Awaiting review"
            ? 4
            : lot.status === "Testing in progress"
              ? 3
              : lot.status === "Pending testing" || lot.status === "Re-sampling"
                ? 2
                : 1;
  return (
    <Modal
      open={!!lot}
      onOpenChange={(v) => !v && close()}
      title={lot.name}
      description={`${lot.grn} / line ${lot.line} · ${lot.batch}`}
      drawer
    >
      <div className="lot-heading">
        <div className="actions">
          <Badge tone={lot.category === "RM" ? "blue" : "neutral"}>
            {lot.category === "RM" ? "Raw material" : "Packaging material"}
          </Badge>
          <Badge>{lot.plant}</Badge>
          <StatusBadge
            status={lot.warehouse ? "Released to production" : lot.status}
          />
        </div>
        <Button
          size="sm"
          onClick={() => exportInspection(lot, "Master report", state)}
        >
          <FileDown size={15} />
          Inspection report
        </Button>
      </div>
      <div className="journey">
        {stages.map((x, i) => (
          <div
            className={i < progress ? "done" : i === progress ? "current" : ""}
            key={x}
          >
            <span>{i < progress ? <Check size={12} /> : i + 1}</span>
            <small>{x}</small>
          </div>
        ))}
      </div>
      <div className="lot-facts">
        {lot.analysisNumber&&<div><small>ANALYSIS NO.</small><strong>{lot.analysisNumber}</strong></div>}
        <div>
          <small>SUPPLIER</small>
          <strong>{lot.supplier}</strong>
        </div>
        <div>
          <small>QUANTITY RECEIVED</small>
          <strong>
            {lot.quantity.toLocaleString()} {lot.uom}
          </strong>
        </div>
        <div>
          <small>RECEIVED</small>
          <strong>{formatDate(lot.received)}</strong>
        </div>
        <div>
          <small>SPECIFICATION</small>
          <strong>
            {a.spec
              ? `Rev. ${String(a.spec.revision).padStart(2, "0")} · pinned`
              : currentSpec(state, lot.code, lot.supplier)
                ? "Ready to pin"
                : "Missing approved spec"}
          </strong>
        </div>
      </div>
      <div className="tabs">
        {["Documents", "Inspection", "Review & release", "Traceability"].map(
          (x) => (
            <button
              key={x}
              className={tab === x ? "active" : ""}
              onClick={() => setTab(x)}
            >
              {x}
            </button>
          ),
        )}
      </div>
      {tab === "Documents" ? (
        <Documents
          key={lot.id}
          lot={lot}
          state={state}
          actor={actor}
          run={run}
          notify={notify}
        />
      ) : tab === "Inspection" ? (
        <Tests
          key={a.id + "-" + actor.id}
          lot={lot}
          state={state}
          actor={actor}
          run={run}
          notify={notify}
        />
      ) : tab === "Review & release" ? (
        <ReviewRelease lot={lot} state={state} actor={actor} run={run} />
      ) : (
        <Traceability lot={lot} state={state} />
      )}
    </Modal>
  );
}
function Documents({
  lot,
  state,
  actor,
  run,
  notify,
}: {
  lot: Lot;
  state: State;
  actor: Actor;
  run: Run;
  notify: (message: string, error?: boolean) => void;
}) {
  const [checks, setChecks] = useState(lot.documents),
    [reason, setReason] = useState("");
  const editable =
    lot.status === "Document verification" &&
    (["QA Manager", "QA Inspector"].includes(actor.role)||hasIncomingMaterialsAccess(actor));
  return (
    <>
      <div className="section-title">
        <div>
          <h3>Document verification</h3>
          <p>
            Confirm identification and documents against the approved material
            specification.
          </p>
        </div>
        <Badge>
          {checks.filter((c) => c.result === "Verified").length} /{" "}
          {checks.length} verified
        </Badge>
      </div>
      {["QA Manager", "QA Inspector"].includes(actor.role) &&
        !["Approved", "Rejected"].includes(lot.status) && (
          <Assignment lot={lot} run={run} />
        )}
      {(actor.role === "Warehouse"||hasIncomingMaterialsAccess(actor)) && lot.status === "Document verification" && (
        <ReceiptCorrection lot={lot} run={run} />
      )}
      <div className="document-list">
        {checks.map((d, i) => (
          <div className="document-row" key={d.name}>
            <span
              className={
                d.result === "Verified" ? "doc-check good" : "doc-check"
              }
            >
              {d.result === "Verified" ? (
                <Check size={16} />
              ) : (
                <FileText size={16} />
              )}
            </span>
            <div>
              <strong>{d.name}</strong>
              <small>
                {d.by
                  ? `${d.by} · ${formatDate(d.at || "")}`
                  : "Mandatory verification"}
              </small>
            </div>
            {editable ? (
              <Select
                aria-label={`${d.name} verification`}
                value={d.result}
                onChange={(e) =>
                  setChecks(
                    checks.map((x, n) =>
                      n === i
                        ? { ...x, result: e.target.value as typeof d.result }
                        : x,
                    ),
                  )
                }
              >
                <option>Pending</option>
                <option>Verified</option>
                <option>Failed</option>
              </Select>
            ) : (
              <StatusBadge status={d.result} />
            )}
          </div>
        ))}
      </div>
      {editable && (
        <>
          <Field label="Verification remarks / discrepancy reason">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Required if any document fails verification"
            />
          </Field>
          <div className="callout">
            A document discrepancy quarantines the material and creates an NCR
            under QA-QP-G11. Testing requires an approved specification.
          </div>
          <div className="modal-actions">
            <Button
              onClick={() =>
                setChecks(checks.map((x) => ({ ...x, result: "Verified" })))
              }
            >
              Mark checklist verified
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                run({ type: "verify", id: lot.id, data: { checks, reason } })
              }
            >
              <ShieldCheck size={16} />
              Save verification
            </Button>
          </div>
        </>
      )}
      <div className="section-title separated">
        <div>
          <h3>Supporting documents</h3>
          <p>
            {process.env.NEXT_PUBLIC_PQMS_MODE === "live"
              ? "Private document storage"
              : "Demo files stay in this browser. Use sample documents only."}{" "}
            · PDF, JPEG, PNG · up to 10 MB
          </p>
        </div>
        {(["QA Manager", "QA Inspector", "Laboratory", "Warehouse"].includes(
          actor.role,
        ) || hasIncomingMaterialsAccess(actor)) && (
          <label className="btn btn-secondary btn-sm">
            <Upload size={15} />
            Attach file
            <input
              className="hidden"
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const id = crypto.randomUUID();
                  const path = await saveFile(file, id, lot.plant);
                  await run({
                    type: "attachment",
                    id: lot.id,
                    data: {
                      attachmentId: id,
                      path,
                      name: file.name,
                      mime: file.type,
                      size: file.size,
                    },
                  });
                } catch (e) {
                  notify((e as Error).message, true);
                }
              }}
            />
          </label>
        )}
      </div>
      <div className="attachment-list">
        {state.attachments
          .filter((a) => a.lotId === lot.id)
          .map((a) => (
            <button
              key={a.id}
              onClick={() =>
                openFile(a.path).catch((e) => notify(e.message, true))
              }
            >
              <Paperclip size={16} />
              <span>
                {a.name}
                <small>
                  {Math.round(a.size / 1024)} KB · {a.by}
                </small>
              </span>
              <FileDown size={16} />
            </button>
          ))}
        {!state.attachments.some((a) => a.lotId === lot.id) && (
          <p className="subtle">
            No attachments yet. Verification records are retained in the audit
            history.
          </p>
        )}
      </div>
    </>
  );
}
function Tests({
  lot,
  state,
  actor,
  run,
  notify,
}: {
  lot: Lot;
  state: State;
  actor: Actor;
  run: Run;
  notify: (message: string, error?: boolean) => void;
}) {
  const a = activeAttempt(lot),
    spec = a.spec;
  const key = `pqms-draft-${a.id}-${actor.id}`;
  const [readings, setReadings] = useState<Reading[]>(() => {
    try {
      const local = localStorage.getItem(key);
      if (local && !a.submittedAt) return JSON.parse(local).readings;
    } catch {}
    return a.readings;
  });
  const [defects, setDefects] = useState<Defect[]>(a.defects),
    [attributeChecked, setAttributeChecked] = useState(a.attributeChecked),
    [group, setGroup] = useState(
      lot.category === "PM" ? "Attribute" : "Laboratory",
    ),
    [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(""),
    [defect, setDefect] = useState({
      category: defectCategories[0],
      classification: "Major",
      description: "",
      count: 1,
    });
  const dirtyVersion = useRef(0);
  const canEdit =
    ["QA Manager", "QA Inspector", "Laboratory"].includes(actor.role) &&
    ["Testing in progress"].includes(lot.status) &&
    (actor.role !== "Laboratory" || lot.assigned === actor.id);
  const setReading = (id: string, values: Partial<Reading>) => {
    setReadings((prev) => {
      const existing = prev.find((r) => r.parameterId === id) || {
        parameterId: id,
        values: Array(
          spec?.parameters.find((p) => p.id === id)?.samples || 1,
        ).fill(""),
        equipment: "",
        remarks: "",
      };
      return [
        ...prev.filter((r) => r.parameterId !== id),
        { ...existing, ...values },
      ];
    });
    setDirty(true);
    dirtyVersion.current++;
  };
  useEffect(() => {
    if (!dirty || !canEdit) return;
    localStorage.setItem(
      key,
      JSON.stringify({ readings, defects, attributeChecked }),
    );
    const rev = dirtyVersion.current;
    const timer = setTimeout(async () => {
      setSaving(true);
      const ok = await run({
        type: "save-results",
        id: lot.id,
        data: { readings, defects, attributeChecked },
      });
      setSaving(false);
      if (ok && dirtyVersion.current === rev) {
        setDirty(false);
        setSaved("Draft saved");
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [readings, defects, attributeChecked, dirty, canEdit, key, lot.id, run]);
  if (!spec)
    return (
      <Empty
        title="Approved specification required"
        description="Complete document verification and pin an approved material specification before testing."
      />
    );
  const draft = structuredClone(lot);
  Object.assign(activeAttempt(draft), { readings, defects, attributeChecked });
  if (!activeAttempt(draft).aql)
    activeAttempt(draft).aql = state.plans.find(
      (p) => lot.quantity >= p.minLot && lot.quantity <= p.maxLot,
    );
  const evaluation = evaluate(draft);
  return (
    <>
      <div className="section-title">
        <div>
          <h3>
            Incoming{" "}
            {lot.category === "RM" ? "raw material" : "packaging material"}{" "}
            inspection
          </h3>
          <p>
            {lot.category === "PM"
              ? "QA-FO-G30 · QA-FO-G32 · QA-FO-G28"
              : "Configurable laboratory inspection"}{" "}
            · Attempt {a.number}
          </p>
        </div>
        {["Pending testing", "Re-sampling"].includes(lot.status) && (
          <Button
            variant="primary"
            onClick={() => run({ type: "start", id: lot.id })}
          >
            <FlaskConical size={16} />
            Start testing
          </Button>
        )}
      </div>
      {spec.synthetic && (
        <div className="callout warning">
          Synthetic demonstration specification. These limits are for software
          testing and must be replaced before production use.
        </div>
      )}
      {!a.startedAt && (
        <div className="callout">
          Starting the inspection records the sampling handoff, inspector and
          timestamp automatically. No separate sampling form is required.
        </div>
      )}
      {lot.category === "PM" && (
        <div className="pill-tabs">
          {["Attribute", "Variable", "Functional"].map((x) => (
            <button
              key={x}
              className={group === x ? "active" : ""}
              onClick={() => setGroup(x)}
            >
              {x}
              <span>
                {x === "Attribute" ? "G30" : x === "Variable" ? "G32" : "G28"}
              </span>
            </button>
          ))}
        </div>
      )}
      {group === "Attribute" ? (
        <>
          <div className="sampling-box">
            <div>
              <small>SAMPLING METHODOLOGY</small>
              <strong>ISO 2859-1 · Single · Normal · S-4</strong>
            </div>
            <div>
              <small>AQL (CRITICAL / MAJOR / MINOR)</small>
              <strong>1.0 / 2.5 / 4.0</strong>
            </div>
            <div>
              <small>LOT SIZE</small>
              <strong>{lot.quantity.toLocaleString()}</strong>
            </div>
          </div>
          {!activeAttempt(draft).aql ? (
            <div className="callout warning">
              Appendix 6.6 provides no code, sample size or Ac/Re values. A QA
              Manager must add a controlled reference in Administration.
              Automated acceptance is blocked.
            </div>
          ) : (
            <div className="callout">
              Code {activeAttempt(draft).aql!.code} ·{" "}
              {activeAttempt(draft).aql!.samples} samples ·{" "}
              {activeAttempt(draft).aql!.reference}
            </div>
          )}
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Defect category</th>
                  <th>Description</th>
                  <th>Classification</th>
                  <th>Count</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {defects.map((d) => (
                  <tr key={d.id}>
                    <td>{d.category}</td>
                    <td>{d.description}</td>
                    <td>
                      <StatusBadge status={d.classification} />
                    </td>
                    <td>{d.count}</td>
                    <td>
                      <button
                        className="icon-btn"
                        disabled={!canEdit}
                        aria-label="Remove defect"
                        onClick={() => {
                          setDefects(defects.filter((x) => x.id !== d.id));
                          setDirty(true);
                          dirtyVersion.current++;
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!defects.length && (
            <p className="subtle padded">
              No defects recorded. Acknowledge the completed attribute
              inspection below.
            </p>
          )}
          {canEdit && (
            <div className="defect-entry">
              <Select
                aria-label="Defect category"
                value={defect.category}
                onChange={(e) =>
                  setDefect({ ...defect, category: e.target.value })
                }
              >
                {defectCategories.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
              <input
                aria-label="Defect description"
                placeholder="Defect description"
                value={defect.description}
                onChange={(e) =>
                  setDefect({ ...defect, description: e.target.value })
                }
              />
              <Select
                aria-label="Defect classification"
                value={defect.classification}
                onChange={(e) =>
                  setDefect({ ...defect, classification: e.target.value })
                }
              >
                {["Critical", "Major", "Minor"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
              <input
                aria-label="Defect count"
                type="number"
                min="1"
                value={defect.count}
                onChange={(e) =>
                  setDefect({ ...defect, count: Number(e.target.value) })
                }
              />
              <Button
                size="sm"
                onClick={() => {
                  if (
                    !defect.description ||
                    !Number.isInteger(defect.count) ||
                    defect.count < 1
                  ) {
                    notify(
                      "Enter a defect description and a positive whole-number count.",
                      true,
                    );
                    return;
                  }
                  setDefects([
                    ...defects,
                    {
                      ...defect,
                      classification:
                        defect.classification as Defect["classification"],
                      id: crypto.randomUUID(),
                    },
                  ]);
                  setDirty(true);
                  dirtyVersion.current++;
                  setDefect({ ...defect, description: "", count: 1 });
                }}
              >
                <Plus size={15} />
                Add
              </Button>
            </div>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={attributeChecked}
              onChange={(e) => {
                setAttributeChecked(e.target.checked);
                setDirty(true);
                dirtyVersion.current++;
              }}
            />
            I completed the applicable visual and attribute checks against the
            pinned specification.
          </label>
        </>
      ) : (
        <>
          {spec.parameters
            .filter((p) => p.group === group)
            .map((p) => {
              const r: Reading = readings.find(
                (r) => r.parameterId === p.id,
              ) || {
                parameterId: p.id,
                values: Array(p.samples).fill(""),
                equipment: "",
                remarks: "",
              };
              const m =
                p.kind === "number" ? measurementSummary(r.values, p) : null;
              return (
                <section className="test-parameter" key={p.id}>
                  <div className="test-heading">
                    <div>
                      <h4>
                        {p.name}{" "}
                        {p.required && <span className="required">*</span>}
                      </h4>
                      <p>
                        {p.kind === "number"
                          ? `${p.min ?? "—"} to ${p.max ?? "—"} ${p.unit} · `
                          : ""}
                        {p.method} · {p.samples} sample
                        {p.samples > 1 ? "s" : ""}
                      </p>
                    </div>
                    <Badge>
                      {p.kind === "number"
                        ? "Each reading in specification"
                        : p.kind === "passfail"
                          ? "Pass / Fail"
                          : "Text comparison"}
                    </Badge>
                  </div>
                  <fieldset disabled={!canEdit || r.naReason !== undefined}>
                    <div
                      className={`readings-grid ${p.samples === 1 ? "single" : ""}`}
                    >
                      {r.values.map((value, i) => (
                        <Field
                          key={i}
                          label={p.samples === 1 ? "Result" : `Sample ${i + 1}`}
                        >
                          {p.kind === "passfail" ? (
                            <Select
                              aria-label={`${p.name} sample ${i + 1}`}
                              value={value}
                              onChange={(e) =>
                                setReading(p.id, {
                                  values: r.values.map((v, n) =>
                                    n === i ? e.target.value : v,
                                  ),
                                })
                              }
                            >
                              <option value="">Choose…</option>
                              <option>Pass</option>
                              <option>Fail</option>
                            </Select>
                          ) : (
                            <input
                              aria-label={`${p.name} sample ${i + 1}`}
                              type={p.kind === "number" ? "number" : "text"}
                              step="any"
                              value={value}
                              className={
                                p.kind === "number" &&
                                value !== "" &&
                                ((p.min !== undefined &&
                                  Number(value) < p.min) ||
                                  (p.max !== undefined &&
                                    Number(value) > p.max))
                                  ? "out-of-spec"
                                  : ""
                              }
                              onChange={(e) =>
                                setReading(p.id, {
                                  values: r.values.map((v, n) =>
                                    n === i ? e.target.value : v,
                                  ),
                                })
                              }
                            />
                          )}
                        </Field>
                      ))}
                    </div>
                    {m && (
                      <div className="calculation-row">
                        <span>
                          Total <b>{m.total?.toFixed(3) ?? "—"}</b>
                        </span>
                        <span>
                          Average <b>{m.average?.toFixed(3) ?? "—"}</b>
                        </span>
                        <span>
                          Min <b>{m.min ?? "—"}</b>
                        </span>
                        <span>
                          Max <b>{m.max ?? "—"}</b>
                        </span>
                        <span className={m.outOfSpec ? "text-danger" : ""}>
                          Individual OOS <b>{m.outOfSpec}</b>
                        </span>
                      </div>
                    )}
                    <div className="form-grid">
                      <Field label="Equipment identification">
                        <input
                          value={r.equipment}
                          placeholder="e.g. scale EQ-001"
                          onChange={(e) =>
                            setReading(p.id, { equipment: e.target.value })
                          }
                        />
                      </Field>
                      {p.kind === "text" && (
                        <Field label="Comparison conformity">
                          <Select
                            aria-label={`${p.name} conformity`}
                            value={r.conformity || ""}
                            onChange={(e) =>
                              setReading(p.id, {
                                conformity: e.target.value as
                                  | "Conform"
                                  | "Not Conform",
                              })
                            }
                          >
                            <option value="">Choose…</option>
                            <option>Conform</option>
                            <option>Not Conform</option>
                          </Select>
                        </Field>
                      )}
                      <Field label="Remarks / acceptance comparison">
                        <input
                          value={r.remarks}
                          onChange={(e) =>
                            setReading(p.id, { remarks: e.target.value })
                          }
                          placeholder={p.reference}
                        />
                      </Field>
                    </div>
                  </fieldset>
                  <label className="check-row">
                    <input
                      disabled={!canEdit}
                      type="checkbox"
                      checked={r.naReason !== undefined}
                      onChange={(e) =>
                        setReading(p.id, {
                          naReason: e.target.checked ? "" : undefined,
                        })
                      }
                    />
                    Mark not applicable with documented justification
                  </label>
                  {r.naReason !== undefined && (
                    <Field label="N/A justification">
                      <textarea
                        disabled={!canEdit}
                        value={r.naReason}
                        onChange={(e) =>
                          setReading(p.id, { naReason: e.target.value })
                        }
                      />
                    </Field>
                  )}
                </section>
              );
            })}
          {!spec.parameters.some((p) => p.group === group) && (
            <Empty
              title="No applicable parameters"
              description={
                ["Insert", "Leaflet"].includes(lot.packagingType)
                  ? "The supplied SOP matrix excludes functional testing for inserts and leaflets."
                  : "This test group is not included in the pinned approved specification."
              }
            />
          )}
        </>
      )}
      <div
        className={`callout ${evaluation.result === "Not Conform" ? "danger" : evaluation.result === "Blocked" ? "warning" : ""}`}
      >
        <strong>
          {evaluation.result === "Blocked"
            ? "Incomplete / blocked"
            : evaluation.result}
        </strong>
        {[...evaluation.failures, ...evaluation.blockers].map((x) => (
          <p key={x}>{x}</p>
        ))}
      </div>
      <div className="modal-actions">
        <span className="save-state">
          {saving
            ? "Saving draft…"
            : dirty
              ? "Unsaved changes"
              : saved || "Saved inspection data"}
        </span>
        <Button
          disabled={!canEdit || saving}
          onClick={async () => {
            if (
              await run({
                type: "save-results",
                id: lot.id,
                data: { readings, defects, attributeChecked },
              })
            ) {
              setDirty(false);
              setSaved("Draft saved");
            }
          }}
        >
          <Save size={16} />
          Save draft
        </Button>
        <Button
          variant="primary"
          disabled={!canEdit || saving}
          onClick={async () => {
            if (
              await run({
                type: "save-results",
                id: lot.id,
                data: { readings, defects, attributeChecked },
              })
            ) {
              setDirty(false);
              if (await run({ type: "submit", id: lot.id })) {
                localStorage.removeItem(key);
                notify("Inspection submitted for result review.");
              }
            }
          }}
        >
          Submit for review
        </Button>
      </div>
    </>
  );
}
function ReviewRelease({
  lot,
  state,
  actor,
  run,
}: {
  lot: Lot;
  state: State;
  actor: Actor;
  run: Run;
}) {
  const [disposition, setDisposition] = useState("Approved"),
    [reason, setReason] = useState(""),
    [verifier, setVerifier] = useState(""),
    [accepted, setAccepted] = useState(lot.quantity),
    [reference, setReference] = useState(""),
    [evidence, setEvidence] = useState("");
  const a = activeAttempt(lot),
    result = evaluate(lot),
    canReview = ["QA Inspector", "QA Manager"].includes(actor.role),
    stickers = state.stickers.filter((s) => s.lotId === lot.id && !s.voidedAt);
  return (
    <>
      <div className="section-title">
        <div>
          <h3>QA result review & disposition</h3>
          <p>Conformity and final disposition are recorded separately.</p>
        </div>
        <StatusBadge status={lot.conformity || "Awaiting results"} />
      </div>
      {lot.status === "Awaiting review" ? (
        <>
          <div
            className={`callout ${result.result === "Conform" ? "" : "warning"}`}
          >
            <strong>Calculated result: {result.result}</strong>
            {[...result.failures, ...result.blockers].map((x) => (
              <p key={x}>{x}</p>
            ))}
          </div>
          <div className="form-grid">
            <Field label="Official final disposition">
              <Select
                disabled={!canReview}
                value={disposition}
                onChange={(e) => setDisposition(e.target.value)}
              >
                {["Approved", "Re-sampling", "Quarantined", "Rejected"].map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
              </Select>
            </Field>
            <Field label="Quantity accepted">
              <input
                disabled={!canReview || disposition !== "Approved"}
                type="number"
                min="0"
                max={lot.quantity}
                value={accepted}
                onChange={(e) => setAccepted(Number(e.target.value))}
              />
            </Field>
            <Field label="Review remarks / justification">
              <textarea
                disabled={!canReview}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            {disposition !== "Approved" && (
              <div className="field">
                <span>Exceptional-case verification</span>
                <p>
                  {a.verifiedBy
                    ? `${a.verifiedBy} · ${formatDate(a.verifiedAt || "")}`
                    : "A second QA account must verify this exceptional case."}
                </p>
                <Button
                  type="button"
                  disabled={
                    !canReview || a.submittedBy === actor.id || !!a.verifiedBy
                  }
                  onClick={() => run({ type: "verify-exception", id: lot.id })}
                >
                  Record my QA verification
                </Button>
              </div>
            )}
          </div>
          {disposition === "Re-sampling" && (
            <div className="callout warning">
              QA Manager authorization is required. The initial inspection is
              retained and a linked attempt is created.
            </div>
          )}
          <div className="modal-actions">
            <Button
              variant="primary"
              disabled={!canReview}
              onClick={() =>
                run({
                  type: "disposition",
                  id: lot.id,
                  data: {
                    disposition,
                    reason,
                    verifier,
                    acceptedQuantity: accepted,
                  },
                })
              }
            >
              <ShieldCheck size={16} />
              Record disposition
            </Button>
          </div>
        </>
      ) : (
        <div className="disposition-card">
          <ShieldCheck size={26} />
          <div>
            <strong>{lot.disposition || "Inspection not yet submitted"}</strong>
            <p>
              {lot.approvedBy
                ? `${lot.approvedBy} · ${formatDate(lot.approvedAt || "")}`
                : a.reviewReason ||
                  "Complete testing and submit the results before disposition."}
            </p>
          </div>
        </div>
      )}
      {["Quarantined", "Rejected"].includes(lot.status) &&
        actor.role === "QA Manager" && (
          <div className="callout warning">
            <p>
              Preserve the original nonconforming inspection. Use re-sampling
              only with a documented valid reason.
            </p>
            <Field label="Re-sampling authorization reason">
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <Button
              onClick={() =>
                run({ type: "resample", id: lot.id, data: { reason } })
              }
            >
              Authorize linked re-sampling
            </Button>
          </div>
        )}
      <div className="section-title separated">
        <div>
          <h3>Controlled material release</h3>
          <p>
            Each acknowledgment records the account and time. SAP confirmation
            is manual in Phase 1.
          </p>
        </div>
      </div>
      <div className="release-step">
        <span
          className={lot.approvedAt ? "release-icon complete" : "release-icon"}
        >
          <ShieldCheck size={20} />
        </span>
        <div>
          <h4>QA approval</h4>
          <p>
            {lot.approvedAt
              ? `${lot.approvedBy} · ${formatDate(lot.approvedAt)}`
              : "Authorized approval is required."}
          </p>
        </div>
        <StatusBadge
          status={lot.status === "Approved" ? "Approved" : "Pending"}
        />
      </div>
      <div className="release-step">
        <span
          className={
            lot.stickerAppliedAt ? "release-icon complete" : "release-icon"
          }
        >
          <PackageCheck size={20} />
        </span>
        <div>
          <h4>Approved stickers applied</h4>
          <p>
            {lot.stickerAppliedAt
              ? `${lot.stickerAppliedBy} · ${formatDate(lot.stickerAppliedAt)}`
              : `${stickers.length} active sticker(s). Issue labels in Sticker management, then acknowledge application.`}
          </p>
        </div>
        {!lot.stickerAppliedAt && (
          <Button
            size="sm"
            disabled={
              !canReview || !stickers.length || lot.status !== "Approved"
            }
            onClick={() => run({ type: "apply-stickers", id: lot.id })}
          >
            Confirm applied
          </Button>
        )}
      </div>
      <div className="release-step">
        <span className={lot.sap ? "release-icon complete" : "release-icon"}>
          <FileText size={20} />
        </span>
        <div>
          <h4>Manual SAP release confirmation</h4>
          <p>
            {lot.sap
              ? `${lot.sap.reference} · ${lot.sap.by} · ${formatDate(lot.sap.at)}`
              : "Awaiting an authorized person’s confirmation. No SAP synchronization is active."}
          </p>
        </div>
        <StatusBadge status={lot.sap ? "Confirmed" : "Pending"} />
      </div>
      {!lot.sap && (
        <div className="release-inputs">
          <Field label="SAP / confirmation reference">
            <input
              disabled={actor.role !== "Warehouse"}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          <Field label="Supporting confirmation evidence">
            <textarea
              disabled={actor.role !== "Warehouse"}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              placeholder="Describe the release confirmation / attached evidence"
            />
          </Field>
          <Button
            disabled={
              actor.role !== "Warehouse" ||
              !lot.stickerAppliedAt ||
              lot.status !== "Approved"
            }
            onClick={() =>
              run({
                type: "sap-release",
                id: lot.id,
                data: { reference, evidence },
              })
            }
          >
            Confirm SAP release
          </Button>
        </div>
      )}
      <div className="release-step">
        <span
          className={lot.warehouse ? "release-icon complete" : "release-icon"}
        >
          <Check size={20} />
        </span>
        <div>
          <h4>Warehouse release acknowledgment</h4>
          <p>
            {lot.warehouse
              ? `${lot.warehouse.reference} · ${lot.warehouse.by} · ${formatDate(lot.warehouse.at)}`
              : lot.sap
                ? "Ready for authorized warehouse acknowledgment."
                : "Blocked until QA approval, sticker application and SAP confirmation are complete."}
          </p>
        </div>
        <StatusBadge status={lot.warehouse ? "Released" : "Pending"} />
      </div>
      {lot.sap && !lot.warehouse && (
        <div className="release-inputs">
          <Field label="Warehouse acknowledgment reference">
            <input
              disabled={actor.role !== "Warehouse"}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          <Button
            variant="primary"
            disabled={actor.role !== "Warehouse" || lot.status !== "Approved"}
            onClick={() =>
              run({
                type: "warehouse-release",
                id: lot.id,
                data: { reference },
              })
            }
          >
            Acknowledge warehouse release
          </Button>
        </div>
      )}
    </>
  );
}
function Traceability({ lot, state }: { lot: Lot; state: State }) {
  return (
    <>
      <div className="section-title">
        <div>
          <h3>Material traceability</h3>
          <p>
            Receipt line, supplier batch, specification version and all
            inspection attempts.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => exportInspection(lot, "Traceability history", state)}
        >
          <FileDown size={15} />
          Export history
        </Button>
      </div>
      {lot.attempts.map((a) => (
        <div className="attempt-card" key={a.id}>
          <div className="actions">
            <strong>Inspection attempt {a.number}</strong>
            <StatusBadge status={a.summary?.result || "Open"} />
          </div>
          <p>
            {a.id} {a.parentId && ` · Linked to ${a.parentId}`}
          </p>
          <div className="form-grid">
            <div>
              <small>PINNED SPECIFICATION</small>
              <p>
                {a.spec
                  ? `${a.spec.code} · Rev ${a.spec.revision} · ${a.spec.id}`
                  : "Not pinned"}
              </p>
            </div>
            <div>
              <small>INSPECTION DATES</small>
              <p>
                Started: {a.startedAt ? formatDate(a.startedAt) : "Pending"}
                <br />
                Reviewed: {a.closedAt ? formatDate(a.closedAt) : "Pending"}
              </p>
            </div>
          </div>
          {a.reason && <p>Authorization: {a.reason}</p>}
          {a.reviewReason && <p>Review: {a.reviewReason}</p>}
          {a.readings.length > 0 && (
            <details>
              <summary>Preserved test results</summary>
              {a.readings.map((r) => (
                <p key={r.parameterId}>
                  <b>
                    {a.spec?.parameters.find((p) => p.id === r.parameterId)
                      ?.name || r.parameterId}
                    :
                  </b>{" "}
                  {r.values.join(", ")} · {r.equipment} · {r.remarks}
                </p>
              ))}
            </details>
          )}
        </div>
      ))}
      <div className="timeline">
        {state.audit
          .filter((x) => x.lotId === lot.id)
          .map((x) => (
            <div className="timeline-event" key={x.id}>
              <span className="timeline-dot" />
              <div>
                <strong>{x.action.replaceAll("-", " ")}</strong>
                <p>
                  {x.actor} ·{" "}
                  {new Date(x.at).toLocaleString("en-GB", {
                    timeZone: "Asia/Kuala_Lumpur",
                  })}
                </p>
                {x.reason && <p>{x.reason}</p>}
                <details>
                  <summary>Audit values</summary>
                  <pre>
                    {JSON.stringify(
                      { before: x.before, after: x.after },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </div>
            </div>
          ))}
      </div>
    </>
  );
}

function Assignment({ lot, run }: { lot: Lot; run: Run }) {
  const [assigned, setAssigned] = useState(lot.assigned);
  return (
    <div className="assignment-row">
      <Field label="Assigned QA / laboratory account">
        {isLive ? (
          <input
            value={assigned}
            onChange={(e) => setAssigned(e.target.value)}
            placeholder="Authorized account UUID"
          />
        ) : (
          <Select
            value={assigned}
            onChange={(e) => setAssigned(e.target.value)}
          >
            <option value="">Unassigned</option>
            {demoActors
              .filter((a) =>
                ["QA Manager", "QA Inspector", "Laboratory"].includes(a.role),
              )
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        )}
      </Field>
      <Button
        size="sm"
        disabled={!assigned || assigned === lot.assigned}
        onClick={() => run({ type: "assign", id: lot.id, data: { assigned } })}
      >
        Assign inspection
      </Button>
    </div>
  );
}

function ReceiptCorrection({ lot, run }: { lot: Lot; run: Run }) {
  return (
    <details className="receipt-correction">
      <summary>Correct receiving details before QA verification</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            data: Record<string, unknown> = Object.fromEntries(f);
          data.quantity = Number(data.quantity);
          data.coa = f.has("coa");
          data.sds = f.has("sds");
          await run({ type: "update-receipt", id: lot.id, data });
        }}
      >
        <div className="form-grid">
          {[
            ["deliveryOrder", "Delivery order"],
            ["po", "Purchase order"],
            ["quantity", "Quantity received"],
            ["uom", "Unit"],
            ["manufactured", "Manufacturing date"],
            ["expires", "Expiry / retest date"],
          ].map(([name, label]) => (
            <Field label={label} key={name}>
              <input
                name={name}
                defaultValue={String(lot[name as keyof Lot] || "")}
                type={
                  name === "quantity"
                    ? "number"
                    : ["manufactured", "expires"].includes(name)
                      ? "date"
                      : "text"
                }
                step="any"
              />
            </Field>
          ))}
        </div>
        <div className="check-row">
          <label>
            <input type="checkbox" name="coa" defaultChecked={lot.coa} />
            COA / COC available
          </label>
          <label>
            <input type="checkbox" name="sds" defaultChecked={lot.sds} />
            SDS required
          </label>
        </div>
        <Button>Save receiving correction</Button>
      </form>
    </details>
  );
}
