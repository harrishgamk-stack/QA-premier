"use client";
import { useEffect, useRef, useState } from "react";
import type { Actor } from "@/lib/model";
import type { RmRecord } from "@/lib/rm-domain";
import type { RmReportData, RmSpecification } from "@/lib/rm-inspection-domain";
import {
  rmCoaDetailKeys,
  rmCoaNumericLimits,
  validateRmCoaInput,
  type RmCoaReviewedInput,
} from "@/lib/rm-coa-domain";
import { readSupplierCoa } from "@/lib/rm-coa-import";
import { rmRequest } from "@/lib/rm-repository";
import { Button, Field, Modal } from "./ui";
type Attachment = NonNullable<RmReportData["attachments"]>[number];
export function RmSupplierCoaDialog({
  actor,
  receipt,
  close,
  saved,
}: {
  actor: Actor;
  receipt: RmRecord;
  close: () => void;
  saved: (spec: RmSpecification, source: Attachment) => void;
}) {
  const [file, setFile] = useState<File | null>(null),
    [input, setInput] = useState<RmCoaReviewedInput>({
      reviewed: false,
      details: {
        materialName: receipt.data.material.name,
        supplierName: receipt.data.supplier.name,
        manufacturer: "",
        itemCode: "",
        category: "",
        precautions: "",
      },
      parameters: [],
    }),
    [warnings, setWarnings] = useState<string[]>([]),
    [text, setText] = useState(""),
    [method, setMethod] = useState("Manual review"),
    [progress, setProgress] = useState(""),
    [extracting, setExtracting] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [source, setSource] = useState<Attachment | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );
  const message = (e: unknown) =>
    e instanceof Error ? e.message : "The COA could not be processed.";
  async function extract(selected: File) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setExtracting(true);
    setError("");
    setWarnings([]);
    setText("");
    setSource(null);
    setFile(null);
    setMethod("Manual review");
    try {
      if (selected.size > 10485760 || !selected.size)
        throw new Error("Choose a supplier COA up to 10 MB.");
      const bytes = new Uint8Array(await selected.slice(0, 8).arrayBuffer()),
        mime =
          new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-"
            ? "application/pdf"
            : bytes[0] === 137 && bytes[1] === 80
              ? "image/png"
              : bytes[0] === 255 && bytes[1] === 216
                ? "image/jpeg"
                : "";
      if (!mime) throw new Error("Choose a PDF, PNG or JPEG supplier COA.");
      const normalized = new File([selected], selected.name, { type: mime });
      setFile(normalized);
      const result = await readSupplierCoa(
        normalized,
        setProgress,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setInput({
        reviewed: false,
        details: {
          ...result.details,
          materialName:
            result.details.materialName || receipt.data.material.name,
          supplierName:
            result.details.supplierName || receipt.data.supplier.name,
        },
        parameters: result.parameters.map((p) => ({
          name: p.name,
          specification: p.specification,
          reference: p.reference,
          method: p.method,
        })),
      });
      setMethod(result.method);
      setWarnings(result.warnings);
      setText(result.text);
      setProgress(
        "Extraction complete. Review the fields and every specification.",
      );
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(message(e));
        setInput({
          reviewed: false,
          details: {
            materialName: receipt.data.material.name,
            supplierName: receipt.data.supplier.name,
            manufacturer: "",
            itemCode: "",
            category: "",
            precautions: "",
          },
          parameters: [],
        });
      }
    } finally {
      if (!controller.signal.aborted) setExtracting(false);
    }
  }
  async function save() {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      validateRmCoaInput(input);
      let document = source;
      if (!document) {
        const signed = await rmRequest<{ path: string; token: string }>(
          actor,
          "report-upload",
          {},
          { recordId: receipt.id, size: file.size, mime: file.type },
        );
        const { supabase } = await import("@/lib/repository");
        const uploaded = await supabase()
          .storage.from("qa-documents")
          .uploadToSignedUrl(signed.path, signed.token, file, {
            contentType: file.type,
          });
        if (uploaded.error) throw uploaded.error;
        document = {
          path: signed.path,
          name: file.name.slice(0, 200),
          mime: file.type,
          size: file.size,
        };
        setSource(document);
      }
      const spec = await rmRequest<RmSpecification>(
        actor,
        "coa-template-create",
        {},
        { recordId: receipt.id, input, source: { ...document, method } },
      );
      saved(spec, document);
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      wide
      title="Create material template from supplier COA"
      description="Upload, review and save a reusable material specification. QA Manager or Administrator approval is not required."
      onOpenChange={(v) => {
        if (!v && !saving) {
          abort.current?.abort();
          close();
        }
      }}
    >
      <Field label="Supplier COA (PDF, scanned PDF, PNG or JPEG; up to 10 MB)">
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          disabled={extracting || saving}
          onChange={(e) => {
            const selected = e.target.files?.[0];
            if (selected) void extract(selected);
            e.target.value = "";
          }}
        />
      </Field>
      {progress && (
        <div className="callout" role="status">
          {progress}
        </div>
      )}
      {extracting ? (
        <div className="modal-actions">
          <Button
            onClick={() => {
              abort.current?.abort();
              close();
            }}
          >
            Cancel extraction
          </Button>
        </div>
      ) : (
        file && (
          <>
            <div className="rmi-summary">
              <p>
                <b>{file.name}</b> · {method} · {input.parameters.length}{" "}
                parameter rows
              </p>
              <Button
                disabled={saving}
                onClick={() => {
                  const url = URL.createObjectURL(file);
                  window.open(url, "_blank", "noopener,noreferrer");
                  setTimeout(() => URL.revokeObjectURL(url), 60000);
                }}
              >
                View original COA
              </Button>
            </div>
            <div className="callout">
              The reviewed details and specifications will be remembered for{" "}
              <b>{receipt.data.material.name}</b> from{" "}
              <b>{receipt.data.supplier.name}</b>. Batch numbers, dates, results
              and release decisions stay specific to each delivery.
            </div>
            {warnings.map((warning, index) => (
              <p key={index} className="muted">
                {warning}
              </p>
            ))}
            <div className="form-grid">
              {rmCoaDetailKeys.map((key) => (
                <Field
                  key={key}
                  label={
                    {
                      materialName: "Material name / description",
                      supplierName: "Supplier",
                      manufacturer: "Manufacturer (if stated)",
                      itemCode: "Item / product code (if stated)",
                      category: "Category (if stated)",
                      precautions: "Storage / precautions (if stated)",
                    }[key]
                  }
                >
                  <textarea
                    disabled={saving}
                    value={input.details[key]}
                    maxLength={
                      ["manufacturer", "precautions"].includes(key) ? 2000 : 300
                    }
                    onChange={(e) =>
                      setInput({
                        ...input,
                        reviewed: false,
                        details: { ...input.details, [key]: e.target.value },
                      })
                    }
                  />
                </Field>
              ))}
            </div>
            <div className="rmi-bulk">
              <div>
                <h3>Parameters and specifications</h3>
                <small>
                  Check specification limits against the original COA. Its batch
                  results are excluded from the reusable template.
                </small>
              </div>
              <Button
                disabled={saving || input.parameters.length >= 100}
                onClick={() =>
                  setInput({
                    ...input,
                    reviewed: false,
                    parameters: [
                      ...input.parameters,
                      {
                        name: "",
                        specification: "",
                        reference: "Supplier COA",
                        method: "As per COA supplier",
                      },
                    ],
                  })
                }
              >
                Add parameter
              </Button>
            </div>
            <div className="table-scroll">
              <table className="data-table rmi-spec-edit">
                <thead>
                  <tr>
                    <th>Parameter / unit</th>
                    <th>Specification / limits</th>
                    <th>Acceptance reference</th>
                    <th>Method</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {input.parameters.map((p, index) => (
                    <tr key={index}>
                      {(
                        [
                          "name",
                          "specification",
                          "reference",
                          "method",
                        ] as const
                      ).map((key) => (
                        <td key={key}>
                          <textarea
                            aria-label={`Parameter ${index + 1} ${key}`}
                            disabled={saving}
                            value={p[key]}
                            maxLength={
                              key === "name"
                                ? 300
                                : key === "specification"
                                  ? 2000
                                  : 1000
                            }
                            onChange={(e) =>
                              setInput({
                                ...input,
                                reviewed: false,
                                parameters: input.parameters.map((row, i) =>
                                  i === index
                                    ? { ...row, [key]: e.target.value }
                                    : row,
                                ),
                              })
                            }
                          />
                          {key === "specification" &&
                            (() => {
                              const limits = rmCoaNumericLimits(
                                p.specification,
                              );
                              return limits.min !== null ||
                                limits.max !== null ? (
                                <small>
                                  Numeric limits: {limits.min ?? "no minimum"}{" "}
                                  to {limits.max ?? "no maximum"}
                                </small>
                              ) : null;
                            })()}
                        </td>
                      ))}
                      <td>
                        <Button
                          size="sm"
                          disabled={saving}
                          onClick={() =>
                            setInput({
                              ...input,
                              reviewed: false,
                              parameters: input.parameters.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                        >
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {text && (
              <details className="rmi-gates">
                <summary>Extracted source text</summary>
                <pre className="rmi-prewrap">{text}</pre>
              </details>
            )}
            <label className="access-check">
              <input
                type="checkbox"
                checked={input.reviewed}
                disabled={saving}
                onChange={(e) =>
                  setInput({ ...input, reviewed: e.target.checked })
                }
              />{" "}
              I checked the material details, parameter names, units and
              specifications against the supplier COA.
            </label>
            <div className="modal-actions">
              <Button disabled={saving} onClick={close}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={saving || !input.reviewed || !input.parameters.length}
                onClick={save}
              >
                {saving
                  ? "Saving template…"
                  : "Save template & use for this delivery"}
              </Button>
            </div>
          </>
        )
      )}
      {error && (
        <div className="callout danger" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
