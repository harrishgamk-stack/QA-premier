import type { Actor, Role } from "./model.ts";

// Keep the existing database role ID and grants; its job is the dedicated RM workflow.
export const isRawMaterialAccount = (actor: Pick<Actor, 'role'>) =>
  actor.role === "Incoming Materials";
export const hasIncomingMaterialsAccess = (actor: Pick<Actor,'role'|'incomingMaterials'>) => isRawMaterialAccount(actor) && actor.incomingMaterials === true;
export const isRawMaterialsOnly = (actor: Pick<Actor,'role'|'incomingMaterials'>) => isRawMaterialAccount(actor) && !hasIncomingMaterialsAccess(actor);
export const incomingMaterialCommands = ['register','import','update-receipt','verify','attachment'] as const;
export const roleLabel = (role: Role) => role === 'Incoming Materials' ? 'Raw Materials' : role;
// Compatibility for the deployed service and existing authorization callers.
export const isIncomingOnly = isRawMaterialAccount;
export const canAccessWorkspaceModule = (actor: Actor, name: string) =>
  !isRawMaterialAccount(actor) || name === "Raw materials" || (hasIncomingMaterialsAccess(actor) && name === 'Incoming materials');
export const canAccessApiModule = (
  actor: Actor,
  module: string,
  method: string,
) =>
  !isIncomingOnly(actor) ||
  module === "rm" ||
  (module === "" && (method === "GET" || hasIncomingMaterialsAccess(actor)));
