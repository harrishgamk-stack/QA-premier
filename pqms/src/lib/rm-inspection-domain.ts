import type { RmRecord } from "./rm-domain";
export interface RmParameter {
  id: string;
  name: string;
  specification: string;
  reference: string;
  method: string;
  min: number | null;
  max: number | null;
  row: number;
}
export interface RmSpecificationData {
  coaSource?: {
    path: string;
    name: string;
    mime: string;
    size: number;
    fileHash: string;
    method: string;
    reviewedBy: string;
    reviewedAt: string;
  };
  exportBaseParameterCount?: number;
  materialName: string;
  supplierName: string;
  manufacturer: string;
  itemCode: string;
  category: string;
  precautions: string;
  formNumber: string;
  effectiveDate: string;
  sourceSheet: string;
  sourceFile: string;
  reviewNotes: string[];
  parameters: RmParameter[];
  preparedBy: string;
  preparedPosition: string;
  preparedDate: string;
}
export interface RmSpecification {
  id: string;
  material_id: string | null;
  supplier_id: string | null;
  revision: number;
  status: "Draft" | "Approved" | "Superseded" | "Template";
  version: number;
  data: RmSpecificationData;
  approved_by: string | null;
  approved_at: string | null;
}
export interface RmResult {
  conformity: "" | "Conform" | "Not Conform";
  actual: string;
}
export interface RmReportData {
  attachments?: { path: string; name: string; size: number; mime: string }[];
  samplingSize: string;
  coaReceived: boolean;
  coaVerified: boolean;
  coaReference: string;
  remarks: string;
  results: Record<string, RmResult>;
  allConformUsed: boolean;
}
export interface RmInspectionReport {
  id: string;
  record_id: string;
  specification_id: string;
  version: number;
  status: "Draft" | "Approved" | "Quarantined" | "Rejected";
  specification: RmSpecification;
  receipt: RmRecord;
  data: RmReportData;
  released_by: string | null;
  released_at: string | null;
  updated_at: string;
}
export const emptyRmReport = (record: RmRecord): RmReportData => ({
  samplingSize: "",
  coaReceived: !!record.coa_document_present,
  coaVerified: record.coa === "Verified",
  coaReference: record.data.coaReason || "",
  remarks: "",
  results: {},
  allConformUsed: false,
});
export function rmResultOutside(
  parameter: RmParameter,
  actual: string,
): boolean {
  if (!actual.trim() || (parameter.min === null && parameter.max === null))
    return false;
  if (
    !/^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$/.test(
      actual.trim(),
    )
  )
    return true;
  const number = Number(actual.trim());
  return (
    !Number.isFinite(number) ||
    (parameter.min !== null && number < parameter.min) ||
    (parameter.max !== null && number > parameter.max)
  );
}
export function rmAllConform(
  parameters: RmParameter[],
  data: RmReportData,
): RmReportData {
  const results = { ...data.results };
  for (const parameter of parameters) {
    const prior = results[parameter.id] || { actual: "", conformity: "" };
    if (
      prior.conformity === "Not Conform" ||
      rmResultOutside(parameter, prior.actual)
    )
      continue;
    results[parameter.id] = { ...prior, conformity: "Conform" };
  }
  return { ...data, results, allConformUsed: true };
}
export function rmReportIssues(
  spec: RmSpecification,
  data: RmReportData,
): string[] {
  const issues: string[] = [];
  if (!["Approved", "Template"].includes(spec.status))
    issues.push("Select a material report template.");
  if (!data.samplingSize.trim()) issues.push("Enter the sampling size.");
  if (
    spec.data.parameters.some((p) => /COA/i.test(p.method)) &&
    (!data.coaReceived || !data.coaVerified || !data.coaReference.trim())
  )
    issues.push(
      "Receive and verify the supplier COA, and enter its reference.",
    );
  for (const p of spec.data.parameters) {
    const result = data.results[p.id];
    if (result?.conformity !== "Conform")
      issues.push(`${p.name}: confirm conformity.`);
    else if (rmResultOutside(p, result.actual))
      issues.push(
        `${p.name}: actual value is outside the limits or is not numeric.`,
      );
  }
  return issues;
}

export function rmReportTemplates(specs: RmSpecification[], receipt: RmRecord) {
  return specs.filter(
    (s) =>
      (s.status === "Template" &&
        (!s.material_id ||
          (s.material_id === receipt.material_id &&
            s.supplier_id === receipt.supplier_id))) ||
      (s.status === "Approved" &&
        s.material_id === receipt.material_id &&
        s.supplier_id === receipt.supplier_id),
  );
}
export function rmSuggestedTemplate(
  specs: RmSpecification[],
  receipt: RmRecord,
  preferred?: string,
) {
  const eligible = rmReportTemplates(specs, receipt);
  if (preferred && eligible.some((s) => s.id === preferred)) return preferred;
  const mapped = [...eligible]
    .sort((a, b) => b.revision - a.revision)
    .find(
      (s) =>
        s.material_id === receipt.material_id &&
        s.supplier_id === receipt.supplier_id,
    );
  if (mapped) return mapped.id;
  const normalize = (text: string) =>
    text.trim().replace(/\s+/g, " ").toLowerCase();
  const matches = eligible.filter(
    (s) =>
      normalize(s.data.materialName) ===
        normalize(receipt.data.material.name) &&
      normalize(s.data.supplierName) === normalize(receipt.data.supplier.name),
  );
  return matches.length === 1 ? matches[0].id : "";
}
