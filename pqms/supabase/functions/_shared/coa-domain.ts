import type { Actor } from "./model.ts";
export interface CoaProductDetails { skuNumber: string; packSize: string; shelfLife: string; market: string }
export interface CoaBatchDetails { manufacturingDate: string; expiryDate: string; batchNo: string; lotNo: string; line: string; shift: string; dateIssued: string; status: string }
export interface CoaParameter { name: string; specification: string; result: string }
export interface CoaProduct { id: string; description: string; description_key: string; details: CoaProductDetails; parameters: Omit<CoaParameter, "result">[]; version: number }
export interface CoaCertificate { id: string; certificate_number: number; product_id: string; description: string; product_details: CoaProductDetails; batch_details: CoaBatchDetails; parameters: CoaParameter[]; version: number; created_at?: string; updated_at?: string; deleted_at?: string | null }
export interface CoaDraft { id?: string; expectedVersion: number; productId?: string; productVersion?: number; description: string; productDetails: CoaProductDetails; batchDetails: CoaBatchDetails; parameters: CoaParameter[]; updateProductDefaults: boolean; reason: string }
export interface CoaAudit { id: string; actor_name: string; reason: string; created_at: string; before_certificate: CoaCertificate | null; after_certificate: CoaCertificate }
export const coaProductFields = [{ key: "skuNumber", label: "SKU Number", max: 26 }, { key: "packSize", label: "Pack Size", max: 26 }, { key: "shelfLife", label: "Shelf Life (Month)", max: 24 }, { key: "market", label: "Market", max: 26 }] as const;
export const coaBatchFields = [{ key: "manufacturingDate", label: "Manufacturing Date", type: "date", max: 10 }, { key: "expiryDate", label: "Expired Date", type: "date", max: 10 }, { key: "batchNo", label: "Batch No", type: "text", max: 36 }, { key: "lotNo", label: "Lot No", type: "text", max: 32 }, { key: "line", label: "Line", type: "text", max: 22 }, { key: "shift", label: "Shift", type: "text", max: 18 }, { key: "dateIssued", label: "Date Issued", type: "date", max: 10 }, { key: "status", label: "Status", type: "status", max: 4 }] as const;
export const blankCoaDetails = (): CoaProductDetails => ({ skuNumber: "", packSize: "", shelfLife: "", market: "" });
export const blankCoaBatch = (): CoaBatchDetails => ({ manufacturingDate: "", expiryDate: "", batchNo: "", lotNo: "", line: "", shift: "", dateIssued: "", status: "" });
export function coaDescriptionKey(value: string) { return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleUpperCase("en"); }
export function canUseCoa(actor: Actor) { return actor.role !== "Incoming Materials" && (actor.role === "Administrator" || actor.role === "Certificate of Analysis" || actor.certificateOfAnalysis === true); }
export function newCoaDraft(product?: CoaProduct): CoaDraft {
  return { expectedVersion: 0, productId: product?.id, productVersion: product?.version, description: product?.description || "", productDetails: product ? structuredClone(product.details) : blankCoaDetails(), batchDetails: blankCoaBatch(), parameters: product ? product.parameters.map(parameter => ({ ...parameter, result: "" })) : [{ name: "", specification: "", result: "" }], updateProductDefaults: !product, reason: "" };
}
export function editCoaDraft(certificate: CoaCertificate, product?: CoaProduct): CoaDraft {
  return { id: certificate.id, expectedVersion: certificate.version, productId: certificate.product_id, productVersion: product?.version, description: certificate.description, productDetails: structuredClone(certificate.product_details), batchDetails: structuredClone(certificate.batch_details), parameters: structuredClone(certificate.parameters), updateProductDefaults: false, reason: "" };
}
function text(value: unknown, label: string, max: number) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new Error(`${label} is required and must be no longer than ${max} characters.`);
  return value.trim();
}
function date(value: string, label: string) { const parsed=new Date(`${value}T00:00:00Z`); if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value < "2000-01-01" || value > "2199-12-31") throw new Error(`Choose a valid ${label.toLowerCase()}.`); }
export function validateCoaDraft(actor: Actor, input: CoaDraft): CoaDraft {
  if (!canUseCoa(actor)) throw new Error("Certificate of Analysis access is required.");
  if (!input || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 0 || typeof input.updateProductDefaults !== "boolean") throw new Error("Invalid certificate request.");
  if (input.id && !/^[a-f\d-]{36}$/i.test(input.id)) throw new Error("Choose a valid certificate.");
  const description = text(input.description, "Item Description", 110), productDetails = blankCoaDetails(), batchDetails = blankCoaBatch();
  for (const field of coaProductFields) productDetails[field.key] = text(input.productDetails?.[field.key], field.label, field.max);
  for (const field of coaBatchFields) { batchDetails[field.key] = text(input.batchDetails?.[field.key], field.label, field.max); if (field.type === "date") date(batchDetails[field.key], field.label); }
  if (batchDetails.expiryDate < batchDetails.manufacturingDate) throw new Error("Expired Date must be on or after Manufacturing Date.");
  if (!["PASS", "FAIL", "HOLD"].includes(batchDetails.status)) throw new Error("Choose PASS, FAIL or HOLD for this certificate.");
  if (!Array.isArray(input.parameters) || input.parameters.length < 1 || input.parameters.length > 15) throw new Error("Enter 1–15 parameters to fit the original certificate template.");
  const parameters = input.parameters.map((parameter, index) => ({ name: text(parameter?.name, `Parameter ${index + 1}`, 140), specification: text(parameter?.specification, `Specification ${index + 1}`, 240), result: text(parameter?.result, `Result ${index + 1}`, 65) }));
  if (new Set(parameters.map(parameter => coaDescriptionKey(parameter.name))).size !== parameters.length) throw new Error("Parameter names must be unique within a certificate.");
  const reason = input.expectedVersion > 0 ? text(input.reason, "Reason for edit", 500) : "Certificate created";
  if (input.expectedVersion > 0 && reason.length < 5) throw new Error("Enter a reason of at least 5 characters for this edit.");
  return { id: input.id, expectedVersion: input.expectedVersion, productId: input.productId, productVersion: input.productVersion, description, productDetails, batchDetails, parameters, updateProductDefaults: input.updateProductDefaults, reason };
}
