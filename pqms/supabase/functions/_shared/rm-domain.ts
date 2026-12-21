import type { Actor, Plant, Status } from "./model.ts";
export type RmBusinessPlant = "A" | "C" | "GMP" | "LD";
export type RmCoa = "Pending verification" | "Verified" | "Not acceptable";
export type RmStatus =
  | "Pending inspection"
  | "Under testing"
  | "Approved"
  | "On hold"
  | "Rejected"
  | "Voided";
export interface RmSupplier {
  id: string;
  code: string;
  name: string;
  contact: string;
  approval: "Pending" | "Approved" | "Rejected";
  active: boolean;
  version: number;
}
export interface RmMaterial {
  id: string;
  code: string;
  name: string;
  default_supplier_id: string;
  suppliers: string[];
  default_plant: RmBusinessPlant | null;
  uom: string;
  kg_factor: number | null;
  active: boolean;
  version: number;
}
export interface RmNumberConfig {
  mode?: "continuous" | "monthly";
  monthly_starts?: Record<string, number>;
  prefix: string;
  suffix: string;
  width: number;
  next_number: number;
  configured: boolean;
  version: number;
}
export interface RmMapping {
  code: RmBusinessPlant;
  plant_id: "A" | "C" | null;
}
export interface RmDraft {
  id: string;
  version: number;
  date: string;
  materialId: string;
  supplierId: string;
  plant: RmBusinessPlant | "";
  deliveryOrder: string;
  quantity: number | null;
  quantityText?: string;
  qtyKg: number | null;
  lotNumber: string;
  coa: RmCoa;
  coaPresent: boolean;
  coaReason: string;
  remarks: string;
  sta: string;
  expiry: string;
  duplicateReason: string;
  reason: string;
}
export interface RmRecord {
  report_id?: string | null;
  report_status?: string | null;
  id: string;
  analysis_no: string;
  received_date: string;
  material_id: string;
  supplier_id: string;
  business_plant: RmBusinessPlant;
  plant_id: "A" | "C";
  data: RmDraft & {
    material: RmMaterial;
    supplier: RmSupplier;
    sign: string;
    signerId: string;
    signedAt: string;
    historical?: {
      analysisNo: string;
      coa: string;
      sign: string;
      source: string;
      row: number;
      expiry?: string;
    };
  };
  version: number;
  lot_id: string | null;
  status: RmStatus;
  coa: RmCoa;
  coa_document_present?: boolean;
  voided: boolean;
  created_at: string;
  updated_at: string;
}
export interface RmAudit {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_name: string;
  reason: string;
  before_data: unknown;
  after_data: unknown;
  created_at: string;
}
export interface RmStats {
  today: number;
  pending: number;
  approved: number;
  rejected: number;
  hold: number;
  expiry: number;
  missingCoa: number;
}
export interface RmBootstrap {
  canApproveSuppliers?: boolean;
  canAddMasters?: boolean;
  canSetNumber?: boolean;
  suppliers: RmSupplier[];
  materials: RmMaterial[];
  mapping: RmMapping[];
  numbering: RmNumberConfig | null;
}
export const rmColumns = [
  "DATE",
  "ANALYSIS NO.",
  "RAW MATERIAL",
  "D/O NUMBER",
  "QUANTITY",
  "QTY/KG",
  "LOT NUMBER",
  "SUPPLIER",
  "COA",
  "REMARKS",
  "STA",
  "PLANT",
  "SIGN",
  "EXP",
] as const;
export const rmStatuses: RmStatus[] = [
  "Pending inspection",
  "Under testing",
  "Approved",
  "On hold",
  "Rejected",
  "Voided",
];
export const rmCanRead = (actor: Actor) =>
  !["Finished Goods", "Certificate of Analysis"].includes(actor.role) &&
  actor.plants.length > 0;
export const rmCanWrite = (actor: Actor) =>
  rmCanRead(actor) &&
  [
    "Administrator",
    "QA Manager",
    "QA Inspector",
    "Incoming Materials",
  ].includes(actor.role);
export const rmCanManage = (actor: Actor) =>
  rmCanRead(actor) && ["Administrator", "QA Manager"].includes(actor.role);
export const rmToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function rmDate(
  value: unknown,
  label: string,
  optional = false,
): string {
  if (optional && (value === "" || value == null)) return "";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error(`${label} must be a valid date.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value ||
    value < "2000-01-01" ||
    value > "2199-12-31"
  )
    throw new Error(`${label} must be a valid date.`);
  return value;
}
export function rmText(
  value: unknown,
  label: string,
  max = 200,
  required = true,
): string {
  if (
    typeof value !== "string" ||
    value.trim().length > max ||
    (required && !value.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw new Error(
      `${label} ${required ? "is required and " : ""}must be at most ${max} characters.`,
    );
  return value.trim();
}
export function rmNewDraft(
  material?: RmMaterial,
  supplierId?: string,
): RmDraft {
  return {
    id: crypto.randomUUID(),
    version: 0,
    date: rmToday(),
    materialId: material?.id || "",
    supplierId: supplierId || material?.default_supplier_id || "",
    plant: material?.default_plant || "",
    deliveryOrder: "",
    quantity: 0,
    qtyKg: null,
    lotNumber: "",
    coa: "Pending verification",
    coaPresent: false,
    coaReason: "",
    remarks: "",
    sta: "",
    expiry: "",
    duplicateReason: "",
    reason: "",
  };
}
export function rmSelectMaterial(
  draft: RmDraft,
  material: RmMaterial,
): RmDraft {
  return {
    ...draft,
    materialId: material.id,
    quantityText: "",
    supplierId: material.default_supplier_id,
    plant: material.default_plant || draft.plant,
    qtyKg:
      material.kg_factor !== null &&
      draft.quantity !== null &&
      draft.quantity > 0
        ? draft.quantity * material.kg_factor
        : null,
  };
}
export function rmQuantityKg(
  quantity: number | null,
  factor: number | null,
  manual: number | null,
): number | null {
  if (quantity === null || !Number.isFinite(quantity) || quantity <= 0)
    throw new Error("Quantity must be positive.");
  const value = factor !== null ? quantity * factor : manual;
  if (value !== null && (!Number.isFinite(value) || value <= 0))
    throw new Error("QTY/KG must be positive when entered.");
  return value;
}
/** Explicit mass expressions only; never evaluate arbitrary spreadsheet text. */
export function rmParseQuantity(
  raw: string,
): { quantity: number; kg: number; uom: string } | null {
  const text = raw.trim().toUpperCase().replace(/,/g, "");
  const match = text.match(
    /^(?:(\d+(?:\.\d+)?)\s*[X×]\s*)?(\d+(?:\.\d+)?)\s*(KG|GM|G)$/,
  );
  if (!match) return null;
  const count = match[1] ? Number(match[1]) : 1;
  const weight = Number(match[2]) * (match[3] === "KG" ? 1 : 0.001);
  const kg = count * weight;
  if (!(count > 0 && kg > 0 && kg < 1e18 && count < 1e15)) return null;
  return {
    quantity: match[1] ? count : kg,
    kg,
    uom: match[1] ? `pack (${match[2]} ${match[3]})` : "kg",
  };
}
export function rmNumberPrefix(prefix: string, date: string): string {
  return prefix
    .replaceAll("{YYYY}", date.slice(0, 4))
    .replaceAll("{Y}", date.slice(3, 4))
    .replaceAll("{MM}", date.slice(5, 7));
}
export function rmReviewIssues(record: RmRecord): string[] {
  if (record.voided) return [];
  const d = record.data,
    issues: string[] = [];
  if (d.quantity === null) issues.push("Quantity is blank.");
  if (d.historical && d.qtyKg === null)
    issues.push("Recorded QTY/KG is blank.");
  if (!d.deliveryOrder) issues.push("D/O number is blank.");
  if (d.historical?.expiry && !d.expiry)
    issues.push(`Invalid EXP: ${d.historical.expiry}`);
  const pack = rmParseQuantity(d.quantityText || "");
  if (pack && (d.qtyKg === null || Math.abs(pack.kg - d.qtyKg) > 0.001))
    issues.push(
      `Quantity ${d.quantityText} calculates ${pack.kg} kg; recorded QTY/KG is ${d.qtyKg ?? "blank"}. Verify both values.`,
    );
  return issues;
}
export function validateRmDraft(
  actor: Actor,
  draft: RmDraft,
  master: RmBootstrap,
  prior?: RmRecord,
): RmDraft {
  if (!rmCanWrite(actor))
    throw new Error("An authorized QA account is required.");
  const material = master.materials.find(
      (item) => item.id === draft.materialId,
    ),
    supplier = master.suppliers.find((item) => item.id === draft.supplierId);
  if (!material || !supplier)
    throw new Error("Choose a material and supplier.");
  const sameDelivery =
    !!prior &&
    prior.material_id === material.id &&
    prior.supplier_id === supplier.id;
  if (
    !sameDelivery &&
    (!material.active ||
      !supplier.active ||
      supplier.approval !== "Approved" ||
      !material.suppliers.includes(supplier.id))
  )
    throw new Error(
      "Choose an active material and active approved supplier authorized for this material.",
    );
  const mapping = master.mapping.find((item) => item.code === draft.plant),
    plantId =
      prior?.business_plant === draft.plant
        ? prior.plant_id
        : mapping?.plant_id;
  const plant: Plant = plantId === "A" ? "Plant A" : "Plant C";
  if (!plantId || !actor.plants.includes(plant))
    throw new Error(
      "This plant must be mapped and included in your account's access.",
    );
  if (!Number.isInteger(draft.version) || draft.version < 0)
    throw new Error("Invalid record version.");
  const date = rmDate(draft.date, "Date"),
    expiry = rmDate(draft.expiry, "EXP", true);
  if (
    !["Pending verification", "Verified", "Not acceptable"].includes(
      draft.coa,
    ) ||
    typeof draft.coaPresent !== "boolean"
  )
    throw new Error("Choose a valid COA state.");
  if (draft.coa === "Verified" && !draft.coaPresent)
    throw new Error("COA evidence must be present before verification.");
  const coaReason = rmText(
    draft.coaReason,
    "COA verification reference",
    1000,
    draft.coa !== "Pending verification",
  );
  const reason = rmText(
    draft.reason,
    "Reason for correction",
    2000,
    draft.version > 0,
  );
  const factor =
    prior?.material_id === material.id
      ? prior.data.material.kg_factor
      : material.kg_factor;
  const quantityText = rmText(
    draft.quantityText || "",
    "Pack quantity",
    100,
    false,
  );
  const pack = quantityText ? rmParseQuantity(quantityText) : null;
  if (quantityText && !pack)
    throw new Error(
      "Enter a mass quantity such as 25 X 20KG, 20,000KG or 50GM.",
    );
  if (
    pack &&
    (draft.quantity === null ||
      Math.abs(pack.quantity - draft.quantity) > 0.000001)
  )
    throw new Error("Quantity does not match the pack expression.");
  const unchangedHistorical =
    !!prior?.data.historical && draft.quantity === prior.data.quantity;
  if (draft.quantity === null && !unchangedHistorical)
    throw new Error("Quantity must be positive.");
  return {
    ...draft,
    date,
    expiry,
    deliveryOrder: rmText(
      draft.deliveryOrder,
      "D/O Number",
      200,
      !(
        prior?.data.historical &&
        draft.deliveryOrder === prior.data.deliveryOrder
      ),
    ),
    lotNumber: rmText(draft.lotNumber, "Lot Number"),
    quantity: draft.quantity,
    quantityText,
    qtyKg:
      prior?.data.historical &&
      quantityText === (prior.data.quantityText || "") &&
      draft.quantity === prior.data.quantity
        ? draft.quantity === null && unchangedHistorical
          ? draft.qtyKg
          : rmQuantityKg(draft.quantity, null, draft.qtyKg)
        : (pack?.kg ?? rmQuantityKg(draft.quantity, factor, draft.qtyKg)),
    coaReason,
    remarks: rmText(draft.remarks, "Remarks", 2000, false),
    sta: rmText(draft.sta, "STA", 100, false),
    reason,
    duplicateReason: rmText(
      draft.duplicateReason,
      "Repeated delivery justification",
      2000,
      false,
    ),
  };
}
export function rmInspectionStatus(
  status: Status | undefined,
  voided = false,
): RmStatus {
  if (voided) return "Voided";
  if (status === "Approved" || status === "Rejected") return status;
  if (status === "Quarantined") return "On hold";
  if (
    status &&
    [
      "Pending testing",
      "Testing in progress",
      "Re-sampling",
      "Awaiting review",
    ].includes(status)
  )
    return "Under testing";
  return "Pending inspection";
}
export function rmRecordCells(row: RmRecord): (string | number | null)[] {
  const d = row.data;
  return [
    row.received_date,
    row.analysis_no,
    d.material.name,
    d.deliveryOrder,
    d.quantityText || d.quantity,
    d.qtyKg,
    d.lotNumber,
    d.supplier.name,
    d.historical?.coa || row.coa,
    d.remarks,
    d.sta,
    row.business_plant,
    d.historical?.sign || d.sign,
    d.expiry || d.historical?.expiry || "",
  ];
}
