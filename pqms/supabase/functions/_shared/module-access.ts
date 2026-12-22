import type { Actor, Role } from "./model.ts";

// Keep the existing database role ID and grants; its job is the dedicated RM workflow.
export const isRawMaterialsOnly = (actor: Pick<Actor, 'role'>) =>
  actor.role === "Incoming Materials";
export const roleLabel = (role: Role) => role === 'Incoming Materials' ? 'Raw Materials' : role;
// Compatibility for the deployed service and existing authorization callers.
export const isIncomingOnly = isRawMaterialsOnly;
export const canAccessWorkspaceModule = (actor: Actor, name: string) =>
  !isRawMaterialsOnly(actor) || name === "Raw materials";
export const canAccessApiModule = (
  actor: Actor,
  module: string,
  method: string,
) =>
  !isIncomingOnly(actor) ||
  module === "rm" ||
  (module === "" && method === "GET");
