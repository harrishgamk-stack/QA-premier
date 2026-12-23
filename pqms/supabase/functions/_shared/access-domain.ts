import type { Actor, Role } from "./model.ts";
import type { FgSection } from "./fg-model.ts";

export const accessRoles: Role[] = ["Incoming Materials", "Finished Goods", "Certificate of Analysis", "QA Inspector", "Laboratory", "Warehouse", "QA Manager", "Plant Manager", "Administrator"];
export const operationGroups = [
  { label: "Receiving & documents", commands: ["register", "import", "update-receipt", "verify", "attachment"] },
  { label: "Laboratory testing", commands: ["assign", "start", "save-results", "submit"] },
  { label: "QA decisions & re-sampling", commands: ["verify-exception", "disposition", "resample"] },
  { label: "Sticker management", commands: ["issue-stickers", "print-stickers", "print-sticker", "void-sticker", "apply-stickers"] },
  { label: "SAP & warehouse release", commands: ["sap-release", "warehouse-release"] },
  { label: "Specifications & AQL", commands: ["create-spec", "update-spec", "revise-spec", "submit-spec", "approve-spec", "add-aql"] },
  { label: "Nonconformance", commands: ["create-ncr", "update-ncr"] },
  { label: "System settings", commands: ["settings"] },
];
export interface AccessUser {
  id: string; name: string; email: string; role: Role; active: boolean; canManageUsers: boolean;
  plants: ("A" | "C")[]; version: number; deniedCommands: string[];
  certificateOfAnalysis?: boolean;
  incomingMaterials?: boolean;
  finishedGoods: { department: "QA" | "Warehouse"; sections: FgSection[] } | null;
}
export type AccessChange = Pick<AccessUser, "id" | "role" | "active" | "canManageUsers" | "plants" | "version" | "deniedCommands" | "finishedGoods" | "certificateOfAnalysis" | "incomingMaterials"> & { reason: string };
export function canManageAccess(actor: Actor) { return actor.role !== "Incoming Materials" && (actor.role === "Administrator" || actor.canManageUsers === true); }
export function canResetStaffPassword(actor: Actor, target: AccessUser) {
  return canManageAccess(actor) && target.active && target.id !== actor.id && (actor.role === "Administrator" || (target.role !== "Administrator" && !target.canManageUsers));
}
export interface StaffPasswordReset { id: string; version: number; password: string; reason: string }
export async function resetStaffPassword(actor: Actor, target: AccessUser, input: StaffPasswordReset, operations: { record: (status: "requested" | "completed" | "failed", reason: string) => Promise<void>; updatePassword: (id: string, password: string) => Promise<void> }) {
  if (!canResetStaffPassword(actor, target)) throw new Error(target.id === actor.id ? "Use Change password to change your own password." : "You cannot reset this account's password.");
  if (input.id !== target.id || input.version !== target.version) throw new Error("This user's access changed. Refresh and retry.");
  if (typeof input.password !== "string" || input.password.length < 8 || input.password.length > 128 || /[\u0000-\u001f\u007f]/.test(input.password)) throw new Error("Use a temporary password of 8–128 characters without control characters.");
  if (typeof input.reason !== "string" || input.reason.trim().length < 5 || input.reason.length > 500) throw new Error("Enter a reason of 5–500 characters.");
  const reason = input.reason.trim();
  // Only the status and reason reach the audit callback. Credentials never do.
  await operations.record("requested", reason);
  try { await operations.updatePassword(target.id, input.password); }
  catch (error) { try { await operations.record("failed", reason); } catch {} throw error; }
  try { await operations.record("completed", reason); }
  catch { throw new Error("The password was reset, but the completion record could not be saved. Contact your Administrator before retrying."); }
}
export function validateAccessChange(actor: Actor, target: AccessUser, input: AccessChange): AccessChange {
  if (!canManageAccess(actor)) throw new Error("User Access permission is required.");
  if (target.id === actor.id) throw new Error("Another access administrator must change your own permissions.");
  if (input.id !== target.id || input.version !== target.version) throw new Error("This user's access changed. Refresh and retry.");
  if (input.role === "Incoming Materials" && (input.canManageUsers || input.certificateOfAnalysis || input.finishedGoods)) throw new Error("Incoming Materials role cannot access other modules or manage users.");
  if (!accessRoles.includes(input.role) || typeof input.active !== "boolean" || typeof input.canManageUsers !== "boolean") throw new Error("Choose a valid role and account status.");
  if (actor.role !== "Administrator" && (target.role === "Administrator" || input.role === "Administrator" || target.canManageUsers !== input.canManageUsers)) throw new Error("Only an Administrator can change administrators or delegate User Access.");
  if (!Array.isArray(input.plants) || input.plants.some(p => !["A", "C"].includes(p)) || new Set(input.plants).size !== input.plants.length) throw new Error("Choose valid plant access.");
  if (["Finished Goods", "Certificate of Analysis"].includes(input.role) && input.plants.length) throw new Error("Choose an incoming-material role before granting plant access.");
  if (input.role === "Finished Goods" && !target.finishedGoods) throw new Error("A Finished Goods department profile is required.");
  if (!["Finished Goods", "Certificate of Analysis"].includes(input.role) && !input.plants.length) throw new Error("This role requires at least one plant.");
  if (input.certificateOfAnalysis !== undefined && typeof input.certificateOfAnalysis !== "boolean") throw new Error("Choose valid Certificate of Analysis access.");
  if ((input.incomingMaterials !== undefined && typeof input.incomingMaterials !== 'boolean') || (input.incomingMaterials === true && input.role !== 'Incoming Materials')) throw new Error('Incoming Materials access is an additional permission for the Raw Materials role.');
  const known = operationGroups.flatMap(group => group.commands);
  if (!Array.isArray(input.deniedCommands) || input.deniedCommands.some(command => !known.includes(command)) || new Set(input.deniedCommands).size !== input.deniedCommands.length) throw new Error("Choose valid operation permissions.");
  if (!!target.finishedGoods !== !!input.finishedGoods) throw new Error("Finished Goods membership must match the existing department profile.");
  if (input.finishedGoods && (!["QA", "Warehouse"].includes(input.finishedGoods.department) || !Array.isArray(input.finishedGoods.sections) || input.finishedGoods.sections.some(s => !["intake", "checks", "release", "warehouse"].includes(s)) || new Set(input.finishedGoods.sections).size !== input.finishedGoods.sections.length)) throw new Error("Choose valid Finished Goods sections.");
  if (typeof input.reason !== "string" || input.reason.trim().length < 5 || input.reason.length > 500) throw new Error("Enter a reason of 5–500 characters.");
  return { id: input.id, role: input.role, active: input.active, canManageUsers: input.canManageUsers, plants: input.plants, version: input.version, deniedCommands: input.deniedCommands, finishedGoods: input.finishedGoods, certificateOfAnalysis: input.certificateOfAnalysis ?? target.certificateOfAnalysis ?? false, incomingMaterials:input.incomingMaterials ?? (input.role==='Incoming Materials' && target.incomingMaterials===true), reason: input.reason.trim() };
}
