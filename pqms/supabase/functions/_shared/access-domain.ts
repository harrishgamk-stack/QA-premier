import type { Actor, Role } from "./model.ts";
import type { FgSection } from "./fg-model.ts";

export const accessRoles: Role[] = ["Finished Goods", "QA Inspector", "Laboratory", "Warehouse", "QA Manager", "Plant Manager", "Administrator"];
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
  finishedGoods: { department: "QA" | "Warehouse"; sections: FgSection[] } | null;
}
export type AccessChange = Pick<AccessUser, "id" | "role" | "active" | "canManageUsers" | "plants" | "version" | "deniedCommands" | "finishedGoods"> & { reason: string };
export function canManageAccess(actor: Actor) { return actor.role === "Administrator" || actor.canManageUsers === true; }
export function validateAccessChange(actor: Actor, target: AccessUser, input: AccessChange): AccessChange {
  if (!canManageAccess(actor)) throw new Error("User Access permission is required.");
  if (target.id === actor.id) throw new Error("Another access administrator must change your own permissions.");
  if (input.id !== target.id || input.version !== target.version) throw new Error("This user's access changed. Refresh and retry.");
  if (!accessRoles.includes(input.role) || typeof input.active !== "boolean" || typeof input.canManageUsers !== "boolean") throw new Error("Choose a valid role and account status.");
  if (actor.role !== "Administrator" && (target.role === "Administrator" || input.role === "Administrator" || target.canManageUsers !== input.canManageUsers)) throw new Error("Only an Administrator can change administrators or delegate User Access.");
  if (!Array.isArray(input.plants) || input.plants.some(p => !["A", "C"].includes(p)) || new Set(input.plants).size !== input.plants.length) throw new Error("Choose valid plant access.");
  if (input.role === "Finished Goods" && input.plants.length) throw new Error("Choose an incoming-material role before granting plant access.");
  if (input.role === "Finished Goods" && !target.finishedGoods) throw new Error("A Finished Goods department profile is required.");
  if (input.role !== "Finished Goods" && !input.plants.length) throw new Error("This role requires at least one plant.");
  const known = operationGroups.flatMap(group => group.commands);
  if (!Array.isArray(input.deniedCommands) || input.deniedCommands.some(command => !known.includes(command)) || new Set(input.deniedCommands).size !== input.deniedCommands.length) throw new Error("Choose valid operation permissions.");
  if (!!target.finishedGoods !== !!input.finishedGoods) throw new Error("Finished Goods membership must match the existing department profile.");
  if (input.finishedGoods && (!["QA", "Warehouse"].includes(input.finishedGoods.department) || !Array.isArray(input.finishedGoods.sections) || input.finishedGoods.sections.some(s => !["intake", "checks", "release", "warehouse"].includes(s)) || new Set(input.finishedGoods.sections).size !== input.finishedGoods.sections.length)) throw new Error("Choose valid Finished Goods sections.");
  if (typeof input.reason !== "string" || input.reason.trim().length < 5 || input.reason.length > 500) throw new Error("Enter a reason of 5–500 characters.");
  return { id: input.id, role: input.role, active: input.active, canManageUsers: input.canManageUsers, plants: input.plants, version: input.version, deniedCommands: input.deniedCommands, finishedGoods: input.finishedGoods, reason: input.reason.trim() };
}
