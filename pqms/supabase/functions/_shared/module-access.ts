import type { Actor } from "./model.ts";

export const isIncomingOnly = (actor: Actor) =>
  actor.role === "Incoming Materials";
export const canAccessWorkspaceModule = (actor: Actor, name: string) =>
  !isIncomingOnly(actor) || name === "Incoming materials";
export const canAccessApiModule = (
  actor: Actor,
  module: string,
  method: string,
) =>
  !isIncomingOnly(actor) ||
  module === "rm" ||
  (module === "" && method === "GET");
