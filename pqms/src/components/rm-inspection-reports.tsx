"use client";
import { useEffect, useState } from "react";
import type { Actor } from "@/lib/model";
import {
  rmCanManage,
  rmCanWrite,
  type RmBootstrap,
  type RmRecord,
} from "@/lib/rm-domain";
import { rmRequest } from "@/lib/rm-repository";
import {
  emptyRmReport,
  rmAllConform,
  rmReportIssues,
  rmResultOutside,
  rmReportTemplates,
  rmSuggestedTemplate,
  type RmSpecification,
  type RmReportData,
  type RmInspectionReport,
} from "@/lib/rm-inspection-domain";
import { createRmInspectionWorkbook } from "@/lib/rm-inspection-workbook";
import type { RmFormTemplate } from '@/lib/rm-form-layout';
import { Badge, Button, Field, Modal, Select } from "./ui";
import { RmSupplierCoaDialog } from "./rm-supplier-coa";
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "The operation could not be completed.";
type SpecList = { specifications: RmSpecification[]; canRelease: boolean };
type History = {
  actor_name: string;
  action: string;
  reason: string;
  created_at: string;
};
type ReportResponse = {
  suggestedSpecificationId?: string;
  report: RmInspectionReport | null;
  record: RmRecord;
  canRelease: boolean;
  audit: History[];
};

export function RmInspectionReportDialog({
  actor,
  record: initial,
  close,
  saved,
}: {
  actor: Actor;
  record: RmRecord;
  close: () => void;
  saved: () => void;
}) {
  const [receipt, setReceipt] = useState(initial),
    [report, setReport] = useState<RmInspectionReport | null>(null),
    [specs, setSpecs] = useState<RmSpecification[]>([]),
    [specId, setSpecId] = useState(""),
    [data, setData] = useState<RmReportData>(emptyRmReport(initial)),
    [canRelease, setCanRelease] = useState(false),
    [history, setHistory] = useState<History[]>([]),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [reason, setReason] = useState("");
  const [importCoa, setImportCoa] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      rmRequest<ReportResponse>(actor, "report", { id: initial.id }),
      rmRequest<SpecList>(actor, "specifications"),
    ])
      .then(([r, s]) => {
        if (!active) return;
        setReceipt(r.record);
        setReport(r.report);
        setData(r.report?.data || emptyRmReport(r.record));
        setCanRelease(r.canRelease);
        setHistory(r.audit);
        setSpecs(s.specifications);
        setSpecId(
          r.report?.specification_id ||
            rmSuggestedTemplate(
              s.specifications,
              r.record,
              r.suggestedSpecificationId,
            ),
        );
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [actor, initial.id]);
  const spec = report?.specification || specs.find((s) => s.id === specId),
    locked = !!report && report.status !== "Draft",
    editable =
      rmCanWrite(actor) &&
      !locked &&
      !loading &&
      !busy &&
      !receipt.voided &&
      !receipt.lot_id,
    issues = spec
      ? rmReportIssues(spec, data)
      : ["Select a material report template."];
  async function save(operation: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await rmRequest<RmInspectionReport>(
        actor,
        "report-save",
        {},
        {
          recordId: receipt.id,
          recordVersion: receipt.version,
          version: report?.version || 0,
          specificationId: specId,
          data,
          operation,
          reason,
        },
      );
      setReport(next);
      setData(next.data);
      setReason("");
      setNotice(
        operation === "release"
          ? "Material released. The incoming register now shows Approved."
          : "Report saved.",
      );
      saved();
      const r = await rmRequest<ReportResponse>(actor, "report", {
        id: receipt.id,
      });
      setHistory(r.audit);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    if (!report) return;
    setBusy(true);
    setError("");
    try {
      const template = await rmRequest<RmFormTemplate>(
        actor,
        "report-template",
        { id: receipt.id },
      );
      const book = await createRmInspectionWorkbook(report, template);
      const bytes = await book.xlsx.writeBuffer();
      const url = URL.createObjectURL(
        new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `${receipt.analysis_no.replace(/[^a-z0-9_-]/gi, "_")} - RAW MATERIAL SPECIFICATION & INCOMING INSPECTION REPORT.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if ((data.attachments?.length || 0) >= 10)
        throw new Error("Attach at most ten documents.");
      if (
        !["application/pdf", "image/png", "image/jpeg"].includes(file.type) ||
        file.size > 10485760 ||
        !file.size
      )
        throw new Error("Choose a PDF, PNG or JPEG up to 10 MB.");
      const signed = await rmRequest<{ path: string; token: string }>(
        actor,
        "report-upload",
        {},
        { recordId: receipt.id, size: file.size, mime: file.type },
      );
      const { supabase } = await import("@/lib/repository");
      const result = await supabase()
        .storage.from("qa-documents")
        .uploadToSignedUrl(signed.path, signed.token, file, {
          contentType: file.type,
        });
      if (result.error) throw result.error;
      setData({
        ...data,
        coaReceived: true,
        attachments: [
          ...(data.attachments || []),
          {
            path: signed.path,
            name: file.name.slice(0, 200),
            size: file.size,
            mime: file.type,
          },
        ],
      });
      setNotice(
        "COA uploaded. Save the report to attach it. Review the document before marking it verified.",
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      wide
      title={`Incoming inspection · ${receipt.analysis_no}`}
      description="QA-FO-G33-05 · Raw Material Specification & Incoming Inspection Report"
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      {loading ? (
        <p>Loading inspection report…</p>
      ) : (
        <>
          <div className="rmi-summary">
            <div>
              <strong>{receipt.data.material.name}</strong>
              <p>{receipt.data.supplier.name}</p>
            </div>
            <Badge tone={report?.status === "Approved" ? "green" : "amber"}>
              {report?.status || "New report"}
            </Badge>
          </div>
          <div className="rmi-details">
            <span>
              D/O <b>{receipt.data.deliveryOrder || "Missing"}</b>
            </span>
            <span>
              Batch / lot <b>{receipt.data.lotNumber}</b>
            </span>
            <span>
              Received <b>{receipt.received_date}</b>
            </span>
            <span>
              Quantity{" "}
              <b>
                {receipt.data.quantityText || receipt.data.quantity}{" "}
                {receipt.data.quantityText ? "" : receipt.data.material.uom}
              </b>
            </span>
            <span>
              Expiry / retest <b>{receipt.data.expiry || "—"}</b>
            </span>
          </div>
          {receipt.lot_id ? (
            <div className="callout">
              This delivery is already in the existing Incoming QA workflow.
              Complete its inspection there.
            </div>
          ) : (
            <>
              {!report && (
                <>
                  <Field label="Raw material report template">
                    <Select
                      value={specId}
                      disabled={!editable}
                      onChange={(e) => setSpecId(e.target.value)}
                    >
                      <option value="">
                        Choose the matching material from the uploaded workbook
                      </option>
                      {rmReportTemplates(specs, receipt).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.data.materialName} · {s.data.itemCode} ·{" "}
                          {s.data.sourceSheet}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button
                    disabled={!editable}
                    onClick={() => setImportCoa(true)}
                  >
                    Material not in templates? Upload supplier COA & extract
                  </Button>
                </>
              )}
              {!spec && (
                <div className="callout">
                  Select the matching material template above. You can save and
                  download the report directly; QA Manager or Administrator
                  approval is not required.
                </div>
              )}
              {spec && (
                <>
                  <div className="rmi-spec">
                    <strong>
                      {spec.data.materialName} · {spec.data.itemCode} · revision{" "}
                      {spec.revision}
                    </strong>
                    <p>Manufacturer: {spec.data.manufacturer}</p>
                    <p>{spec.data.category}</p>
                    <p className="rmi-prewrap">{spec.data.precautions}</p>
                  </div>
                  <div className="form-grid">
                    <Field label="Sampling size">
                      <input
                        value={data.samplingSize}
                        maxLength={200}
                        disabled={!editable}
                        placeholder="Enter the actual sample size"
                        onChange={(e) =>
                          setData({ ...data, samplingSize: e.target.value })
                        }
                      />
                    </Field>
                    <Field label="Supplier COA reference">
                      <input
                        value={data.coaReference}
                        maxLength={1000}
                        disabled={!editable}
                        placeholder="COA number, filename or controlled reference"
                        onChange={(e) =>
                          setData({ ...data, coaReference: e.target.value })
                        }
                      />
                    </Field>
                  </div>
                  <div className="rmi-checks">
                    <label>
                      <input
                        type="checkbox"
                        checked={data.coaReceived}
                        disabled={!editable}
                        onChange={(e) =>
                          setData({
                            ...data,
                            coaReceived: e.target.checked,
                            coaVerified: e.target.checked && data.coaVerified,
                          })
                        }
                      />{" "}
                      COA received
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={data.coaVerified}
                        disabled={!editable || !data.coaReceived}
                        onChange={(e) =>
                          setData({ ...data, coaVerified: e.target.checked })
                        }
                      />{" "}
                      COA checked against this batch and specification
                    </label>
                  </div>
                  <Field label="Attach supplier COA / inspection evidence (PDF or image, up to 10 MB)">
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      disabled={!editable}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void upload(f);
                        e.target.value = "";
                      }}
                    />
                  </Field>
                  {(data.attachments || []).map((a) => (
                    <p key={a.path}>
                      {a.name} · {Math.ceil(a.size / 1024)} KB{" "}
                      {report?.data.attachments?.some(
                        (x) => x.path === a.path,
                      ) ? (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={async () => {
                            try {
                              const r = await rmRequest<{ url: string }>(
                                actor,
                                "report-document",
                                { id: receipt.id, path: a.path },
                              );
                              window.open(
                                r.url,
                                "_blank",
                                "noopener,noreferrer",
                              );
                            } catch (e) {
                              setError(errorText(e));
                            }
                          }}
                        >
                          Open saved document
                        </Button>
                      ) : (
                        <small>Save report to attach</small>
                      )}
                    </p>
                  ))}
                  <div className="rmi-bulk">
                    <div>
                      <h3>Inspection results</h3>
                      <small>
                        Actual values are optional when recording conformity
                        only. Entered numeric values are checked against the
                        approved limits.
                      </small>
                    </div>
                    <Button
                      disabled={!editable}
                      onClick={() => {
                        setData(rmAllConform(spec.data.parameters, data));
                        setNotice(
                          "All unchecked eligible parameters marked Conform. Failed checks and out-of-range results were preserved.",
                        );
                      }}
                    >
                      All conform
                    </Button>
                  </div>
                  <div className="table-scroll">
                    <table className="data-table rmi-results">
                      <thead>
                        <tr>
                          <th>Parameter</th>
                          <th>Specification / reference</th>
                          <th>Method</th>
                          <th>Actual result (optional)</th>
                          <th>Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {spec.data.parameters.map((p) => {
                          const r = data.results[p.id] || {
                            actual: "",
                            conformity: "",
                          };
                          const outside = rmResultOutside(p, r.actual);
                          return (
                            <tr key={p.id}>
                              <td>{p.name}</td>
                              <td className="rmi-prewrap">
                                {p.specification || "—"}
                                <small>{p.reference}</small>
                                {(p.min !== null || p.max !== null) && (
                                  <small>
                                    Numeric limits: {p.min ?? "no minimum"} to{" "}
                                    {p.max ?? "no maximum"}
                                  </small>
                                )}
                              </td>
                              <td>{p.method}</td>
                              <td>
                                <input
                                  aria-label={`${p.name} actual result`}
                                  disabled={!editable}
                                  value={r.actual}
                                  maxLength={1000}
                                  onChange={(e) => {
                                    const actual = e.target.value;
                                    setData({
                                      ...data,
                                      results: {
                                        ...data.results,
                                        [p.id]: {
                                          ...r,
                                          actual,
                                          conformity: rmResultOutside(p, actual)
                                            ? "Not Conform"
                                            : r.conformity,
                                        },
                                      },
                                    });
                                  }}
                                />
                                {outside && (
                                  <small className="rmi-fail">
                                    Outside limits or invalid numeric value
                                  </small>
                                )}
                              </td>
                              <td>
                                <Select
                                  aria-label={`${p.name} conformity`}
                                  disabled={!editable}
                                  value={r.conformity}
                                  onChange={(e) =>
                                    setData({
                                      ...data,
                                      results: {
                                        ...data.results,
                                        [p.id]: {
                                          ...r,
                                          conformity: e.target.value as
                                            | ""
                                            | "Conform"
                                            | "Not Conform",
                                        },
                                      },
                                    })
                                  }
                                >
                                  <option value="">Unchecked</option>
                                  <option>Conform</option>
                                  <option>Not Conform</option>
                                </Select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Field label="Inspection remarks">
                    <textarea
                      disabled={!editable}
                      value={data.remarks}
                      maxLength={4000}
                      onChange={(e) =>
                        setData({ ...data, remarks: e.target.value })
                      }
                    />
                  </Field>
                  {!locked && issues.length > 0 && (
                    <details className="rmi-gates">
                      <summary>
                        {issues.length} check(s) remaining before release
                      </summary>
                      <ul>
                        {issues.map((issue, i) => (
                          <li key={i}>{issue}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {locked && (
                    <div className="callout">
                      {report.status} by {report.released_by} ·{" "}
                      {report.released_at
                        ? new Date(report.released_at).toLocaleString()
                        : ""}
                      . Saved reports keep their original specification and
                      results.
                    </div>
                  )}
                  {locked && canRelease && (
                    <Field label="Reason for correction / reopening">
                      <input
                        value={reason}
                        maxLength={2000}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </Field>
                  )}
                  <div className="modal-actions">
                    <Button onClick={close} disabled={busy}>
                      Close
                    </Button>
                    {report && (
                      <Button disabled={busy} onClick={download}>
                        Download inspection report (.xlsx)
                      </Button>
                    )}
                    {editable && (
                      <Button disabled={busy} onClick={() => save("save")}>
                        Save draft
                      </Button>
                    )}
                    {editable && canRelease && (
                      <>
                        <Button
                          disabled={busy}
                          onClick={() => save("quarantine")}
                        >
                          Quarantine
                        </Button>
                        <Button
                          variant="danger"
                          disabled={busy}
                          onClick={() => save("reject")}
                        >
                          Reject
                        </Button>
                        <Button
                          variant="primary"
                          disabled={busy || issues.length > 0}
                          onClick={() => save("release")}
                        >
                          Release material
                        </Button>
                      </>
                    )}
                    {locked && canRelease && (
                      <Button
                        disabled={busy || reason.trim().length < 5}
                        onClick={() => save("reopen")}
                      >
                        Reopen for correction
                      </Button>
                    )}
                  </div>
                  {!canRelease && (
                    <small>
                      Your account can prepare reports. Material release
                      requires an assigned release permission.
                    </small>
                  )}
                </>
              )}
            </>
          )}
          {notice && (
            <div className="callout" role="status">
              {notice}
            </div>
          )}
          {history.length > 0 && (
            <details className="rmi-gates">
              <summary>Report history</summary>
              {history.map((h, i) => (
                <p key={i}>
                  <b>{h.action}</b> · {h.actor_name} ·{" "}
                  {new Date(h.created_at).toLocaleString()}
                  <br />
                  {h.reason}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {error && (
        <div className="callout danger" role="alert">
          {error}
        </div>
      )}
      {importCoa && (
        <RmSupplierCoaDialog
          actor={actor}
          receipt={receipt}
          close={() => setImportCoa(false)}
          saved={(created, source) => {
            setSpecs((prior) => [
              created,
              ...prior.filter((s) => s.id !== created.id),
            ]);
            setSpecId(created.id);
            setData((prior) => ({
              ...prior,
              results: {},
              allConformUsed: false,
              coaReceived: true,
              coaVerified: false,
              coaReference: prior.coaReference || source.name,
              attachments: [...(prior.attachments || []), source],
            }));
            setImportCoa(false);
            setNotice(
              "Material template saved and selected. Review this delivery’s COA and enter its fresh inspection results.",
            );
          }}
        />
      )}
    </Modal>
  );
}

export function RmSpecificationsDialog({
  actor,
  master,
  close,
}: {
  actor: Actor;
  master: RmBootstrap;
  close: () => void;
}) {
  const [specs, setSpecs] = useState<RmSpecification[]>([]),
    [selected, setSelected] = useState<RmSpecification | null>(null),
    [search, setSearch] = useState(""),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const reload = () =>
    rmRequest<SpecList>(actor, "specifications").then((r) =>
      setSpecs(r.specifications),
    );
  useEffect(() => {
    reload().catch((e) => setError(errorText(e)));
  }, [actor]);
  const editable = rmCanManage(actor) && selected?.status === "Draft" && !busy;
  async function save(operation: string) {
    if (!selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const s = await rmRequest<RmSpecification>(
        actor,
        "specification-save",
        {},
        {
          id: selected.id,
          version: selected.version,
          materialId: selected.material_id,
          supplierId: selected.supplier_id,
          data: selected.data,
          operation,
          reason,
        },
      );
      setSelected(s);
      setReason("");
      await reload();
      setNotice(
        operation === "approve"
          ? "Specification approved and available for inspections."
          : "Specification saved.",
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      wide
      title="Raw material report templates"
      description="Original G33-05 forms from the uploaded workbook. Select a template within a delivery's inspection report to use it directly."
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      {!selected ? (
        <>
          <Field label="Search material, item code or source sheet">
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <div className="callout">
            The uploaded G33-05 templates are ready to use without QA Manager or
            Administrator approval. Choose by material name and source sheet
            where item codes repeat. Older forms 03 and 04 remain in the source
            workbook.
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Item code</th>
                  <th>Supplier</th>
                  <th>Status</th>
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {specs
                  .filter((s) =>
                    `${s.data.materialName} ${s.data.itemCode} ${s.data.sourceSheet}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.data.materialName}
                        <small>
                          Source: {s.data.sourceSheet} · revision {s.revision}
                        </small>
                      </td>
                      <td>{s.data.itemCode}</td>
                      <td>{s.data.supplierName}</td>
                      <td>
                        <Badge
                          tone={s.status === "Approved" ? "green" : "amber"}
                        >
                          {s.status}
                        </Badge>
                      </td>
                      <td>
                        <Button
                          size="sm"
                          onClick={() => {
                            setSelected(structuredClone(s));
                            setReason("");
                            setError("");
                            setNotice("");
                          }}
                        >
                          View template
                        </Button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <Button disabled={busy} onClick={() => setSelected(null)}>
            Back to templates
          </Button>
          <h3>
            {selected.data.materialName} · revision {selected.revision}
          </h3>
          {selected.status !== "Template" &&
            selected.data.reviewNotes.map((note, i) => (
              <div key={i} className="callout">
                {note}
              </div>
            ))}
          <div className="form-grid">
            {selected.status !== "Template" && (
              <>
                <Field label="Link to incoming material">
                  <Select
                    disabled={!editable}
                    value={selected.material_id || ""}
                    onChange={(e) =>
                      setSelected({
                        ...selected,
                        material_id: e.target.value,
                        supplier_id: null,
                      })
                    }
                  >
                    <option value="">Select material</option>
                    {master.materials
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} · {m.name}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field label="Link to approved supplier">
                  <Select
                    disabled={!editable}
                    value={selected.supplier_id || ""}
                    onChange={(e) =>
                      setSelected({ ...selected, supplier_id: e.target.value })
                    }
                  >
                    <option value="">Select supplier</option>
                    {master.suppliers
                      .filter(
                        (s) =>
                          s.active &&
                          s.approval === "Approved" &&
                          master.materials
                            .find((m) => m.id === selected.material_id)
                            ?.suppliers.includes(s.id),
                      )
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </Select>
                </Field>
              </>
            )}
            {(
              [
                "materialName",
                "supplierName",
                "manufacturer",
                "itemCode",
                "category",
                "precautions",
              ] as const
            ).map((key) => (
              <Field
                key={key}
                label={
                  {
                    materialName: "Material name on report",
                    supplierName: "Supplier name on report",
                    manufacturer: "Manufacturer",
                    itemCode: "Item code",
                    category: "Category",
                    precautions: "Storage and safety precautions",
                  }[key]
                }
              >
                <textarea
                  disabled={!editable}
                  value={selected.data[key]}
                  onChange={(e) =>
                    setSelected({
                      ...selected,
                      data: { ...selected.data, [key]: e.target.value },
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <div className="table-scroll">
            <table className="data-table rmi-spec-edit">
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Specification</th>
                  <th>Acceptance reference</th>
                  <th>Method</th>
                  <th>Numeric min</th>
                  <th>Numeric max</th>
                </tr>
              </thead>
              <tbody>
                {selected.data.parameters.map((p, index) => (
                  <tr key={p.id}>
                    {(
                      [
                        "name",
                        "specification",
                        "reference",
                        "method",
                        "min",
                        "max",
                      ] as const
                    ).map((key) => (
                      <td key={key}>
                        {key === "min" || key === "max" ? (
                          <input
                            aria-label={`${p.name} ${key}`}
                            type="number"
                            step="any"
                            disabled={!editable}
                            value={p[key] ?? ""}
                            onChange={(e) =>
                              setSelected({
                                ...selected,
                                data: {
                                  ...selected.data,
                                  parameters: selected.data.parameters.map(
                                    (x, i) =>
                                      i === index
                                        ? {
                                            ...x,
                                            [key]:
                                              e.target.value === ""
                                                ? null
                                                : Number(e.target.value),
                                          }
                                        : x,
                                  ),
                                },
                              })
                            }
                          />
                        ) : (
                          <textarea
                            aria-label={`${p.name} ${key}`}
                            disabled={!editable}
                            value={p[key]}
                            onChange={(e) =>
                              setSelected({
                                ...selected,
                                data: {
                                  ...selected.data,
                                  parameters: selected.data.parameters.map(
                                    (x, i) =>
                                      i === index
                                        ? { ...x, [key]: e.target.value }
                                        : x,
                                  ),
                                },
                              })
                            }
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">
            Confirm numeric limits against the specification text. Blank limits
            mean conformity is judged manually. These original workbook
            templates can be used directly from a delivery's inspection report.
          </p>
          {rmCanManage(actor) && selected.status !== "Template" && (
            <>
              <Field label="Review / approval reference or revision reason">
                <input
                  value={reason}
                  maxLength={2000}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <div className="modal-actions">
                {editable ? (
                  <>
                    <Button
                      disabled={busy || reason.trim().length < 5}
                      onClick={() => save("save")}
                    >
                      Save draft
                    </Button>
                    <Button
                      variant="primary"
                      disabled={
                        busy ||
                        reason.trim().length < 5 ||
                        !selected.material_id ||
                        !selected.supplier_id
                      }
                      onClick={() => save("approve")}
                    >
                      Approve specification
                    </Button>
                  </>
                ) : (
                  selected.status === "Approved" && (
                    <Button
                      disabled={busy || reason.trim().length < 5}
                      onClick={() => save("revise")}
                    >
                      Create revision / copy
                    </Button>
                  )
                )}
              </div>
            </>
          )}
        </>
      )}
      {notice && (
        <div className="callout" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="callout danger" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
