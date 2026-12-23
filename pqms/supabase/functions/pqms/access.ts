import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import type { Actor } from "../_shared/model.ts";
import { canManageAccess, resetStaffPassword, validateAccessChange, type AccessUser, type AccessChange, type StaffPasswordReset } from "../_shared/access-domain.ts";
function fail(error: { message: string } | null) { if (error) throw new Error(error.message); }

async function listAccess(db: SupabaseClient): Promise<AccessUser[]> {
  const [profiles, plants, permissions, staff] = await Promise.all([
    db.from("profiles").select("id,display_name,role_id,active,can_manage_users,access_version").order("display_name"),
    db.from("user_plant_access").select("user_id,plant_id"),
    db.from("user_permissions").select("user_id,permission,allowed"),
    db.from("fg_staff").select("user_id,email,department,sections"),
  ]);
  for (const result of [profiles, plants, permissions, staff]) fail(result.error);
  const emails = new Map<string, string>();
  for (let page = 1; page <= 100; page++) {
    const result = await db.auth.admin.listUsers({ page, perPage: 1000 }); fail(result.error);
    result.data.users.forEach(user => emails.set(user.id, user.email || ""));
    if (result.data.users.length < 1000) break;
  }
  return (profiles.data || []).map(profile => {
    const fg = staff.data?.find(item => item.user_id === profile.id);
    return { id: profile.id, name: profile.display_name, email: emails.get(profile.id) || fg?.email || "", role: profile.role_id, active: profile.active, canManageUsers: profile.can_manage_users, version: profile.access_version,
      plants: (plants.data || []).filter(item => item.user_id === profile.id).map(item => item.plant_id),
      deniedCommands: (permissions.data || []).filter(item => item.user_id === profile.id && !item.allowed && item.permission !== "coa" && item.permission !== "incoming-materials").map(item => item.permission),
      incomingMaterials: profile.role_id === "Incoming Materials" && (permissions.data||[]).some(item=>item.user_id===profile.id&&item.permission==="incoming-materials"&&item.allowed),
      certificateOfAnalysis: ["Administrator", "Certificate of Analysis"].includes(profile.role_id) || (permissions.data || []).some(item => item.user_id === profile.id && item.permission === "coa" && item.allowed),
      finishedGoods: fg ? { department: fg.department, sections: fg.sections } : null };
  });
}
export async function handleUserAccess(req: Request, db: SupabaseClient, actor: Actor, respond: (body: unknown, status?: number) => Response) {
  if (!canManageAccess(actor)) return respond({ error: "User Access permission is required." }, 403);
  const users = await listAccess(db);
  if (req.method === "GET") return respond({ users, passwordResetAvailable: true });
  const raw = await req.text();
  if (raw.length > 10000) return respond({ error: "Request is too large." }, 413);
  const input = JSON.parse(raw) as AccessChange & StaffPasswordReset;
  const target = users.find(user => user.id === input.id);
  if (!target) return respond({ error: "Choose an existing account." }, 404);
  if (new URL(req.url).searchParams.get("action") === "reset-password") {
    const requestId = crypto.randomUUID();
    await resetStaffPassword(actor, target, input, {
      record: async (status, reason) => {
        const result = await db.from("user_access_audit").insert({ actor_id: actor.id, target_id: target.id, reason,
          before_access: { event: "staff_password_reset", requestId }, after_access: { event: "staff_password_reset", requestId, status } });
        fail(result.error);
      },
      updatePassword: async (id, password) => { const result = await db.auth.admin.updateUserById(id, { password }); fail(result.error); },
    });
    return respond({ reset: true, email: target.email });
  }
  const change = validateAccessChange(actor, target, input);
  const result = await db.rpc("pqms_update_user_access", { p_actor: actor.id, p_change: change });
  if (result.error?.code === "40001") return respond({ error: "This user's access changed. Refresh and retry." }, 409);
  fail(result.error);
  return respond({ users: await listAccess(db) });
}
