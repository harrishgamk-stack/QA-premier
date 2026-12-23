import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import type { Actor } from "../_shared/model.ts";
import type { FgRow, FgStaff } from "../_shared/fg-model.ts";
import { applyFgChanges, fgMonthsBetween, validFgMonth, validateFgCells } from "../_shared/fg-domain.ts";
import { fgCanDelete } from "../_shared/fg-model.ts";
import { validateDeletionRequest } from "../_shared/record-deletion.ts";

function fail(error: { message: string } | null) { if (error) throw new Error(error.message); }
async function provisionStaff(db: SupabaseClient, staff: FgStaff) {
  if (staff.user_id) return staff.user_id;
  let userId: string | undefined;
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    fail(error);
    userId = data.users.find((user) => user.email?.toLowerCase() === staff.email.toLowerCase())?.id;
    if (userId || data.users.length < 1000) break;
  }
  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({ email: staff.email, email_confirm: true, user_metadata: { display_name: staff.name } });
    fail(error); userId = data.user!.id;
  }
  const { data: existing, error: profileError } = await db.from("profiles").select("id,active").eq("id", userId).maybeSingle();
  fail(profileError);
  if (existing && !existing.active) throw new Error("This account is inactive. Review it in Supabase before restoring access.");
  if (!existing) {
    const { error } = await db.from("profiles").insert({ id: userId, display_name: staff.name, role_id: "Finished Goods", active: true });
    fail(error);
  }
  const { error } = await db.from("fg_staff").update({ user_id: userId }).eq("staff_id", staff.staff_id).is("user_id", null);
  fail(error);
  return userId;
}

export async function handleFinishedGoods(req: Request, db: SupabaseClient, actor: Actor, respond: (body: unknown, status?: number) => Response): Promise<Response> {
  if (!actor.finishedGoods && !["Administrator", "QA Manager", "Plant Manager"].includes(actor.role)) return respond({ error: "Your account has no Finished Goods access." }, 403);
  const url = new URL(req.url), action = url.searchParams.get("action") || "list";
  if (req.method === "GET") {
    if (action === "deletion-activity") {
      const { data, error } = await db.from('fg_tracking_audit').select('id,row_id,month,actor_name,action,reason,created_at,before_cells').in('action', ['Record deleted', 'Record restored']).order('created_at', { ascending: false }).limit(20);
      fail(error); return respond({ events: data || [] });
    }
    if (action === "products") {
      const { data, error } = await db.rpc("fg_product_names");
      fail(error); return respond({ products: data || [] });
    }
    if (action === "staff") {
      const { data, error } = await db.from("fg_staff").select("staff_id,name,email,department,sections,active,user_id").order("staff_id");
      fail(error);
      return respond({ staff: (data || []).map(({ user_id, ...person }) => ({ ...person, account_ready: !!user_id })) });
    }
    if (action === "months") {
      const { data, error } = await db.from("fg_months").select("month,template_key,source_name,importing,expected_count,fg_tracking_rows(count)").is("fg_tracking_rows.deleted_at",null).order("month");
      fail(error);
      return respond({ months: (data || []).map(({ fg_tracking_rows, ...month }) => ({ ...month, count: fg_tracking_rows?.[0]?.count || 0 })) });
    }
    if (action === "audit") {
      const rowId = url.searchParams.get("id");
      if (!rowId || !/^[a-f\d-]{36}$/i.test(rowId)) throw new Error("Choose a valid tracking row.");
      const { data, error } = await db.from("fg_tracking_audit").select("id,row_id,month,actor_name,action,reason,created_at,before_cells,after_cells").eq("row_id", rowId).order("created_at", { ascending: false }).limit(100);
      fail(error); return respond({ audit: data || [] });
    }
    const page = Math.max(1, Math.min(1000, Number(url.searchParams.get("page")) || 1));
    const exporting = action === "export", size = exporting ? 1000 : 50;
    let exportRevision: number | null = null;
    if (exporting) {
      const { count, error } = await db.from("fg_tracking_audit").select("id", { count: "exact", head: true });
      fail(error); exportRevision = count;
    }
    const deleted=url.searchParams.get("deleted")==="true";
    if(deleted&&!fgCanDelete(actor))return respond({error:"Active approval tracking staff access is required to view deleted records."},403);
    let query = db.from("fg_tracking_rows").select("id,month,sequence,cells,version,source_row,source_name,updated_at,deleted_at,deleted_actor:profiles!fg_tracking_rows_deleted_by_fkey(display_name)", { count: "exact" });
    query=deleted?query.not("deleted_at","is",null):query.is("deleted_at",null);
    if (exporting) {
      const from = validFgMonth(url.searchParams.get("from")), to = validFgMonth(url.searchParams.get("to"));
      fgMonthsBetween(from, to);
      query = query.gte("month", from).lte("month", to).order("month");
    } else {
      query = query.eq("month", validFgMonth(url.searchParams.get("month")));
      const search = (url.searchParams.get("search") || "").slice(0, 100).replace(/[^\p{L}\p{N} _-]/gu, "").trim();
      if (search) query = query.or(`cells->>0.ilike.*${search}*,cells->>4.ilike.*${search}*`);
    }
    const { data, error, count } = await query.order("sequence").range((page - 1) * size, page * size - 1);
    fail(error);
    if (exporting) {
      const after = await db.from("fg_tracking_audit").select("id", { count: "exact", head: true });
      fail(after.error);
      if (after.count !== exportRevision) return respond({ error: "Tracking changed during export. Please download again." }, 409);
    }
    return respond({ rows: (data || []).map(({ deleted_actor, ...row }) => ({ ...row, deleted_by_name: (deleted_actor as unknown as { display_name: string } | null)?.display_name || null })), count: count || 0, page, pageSize: size, revision: exportRevision });
  }
  const raw = await req.text();
  if (raw.length > 2_000_000) return respond({ error: "Upload smaller import chunks." }, 413);
  const body = JSON.parse(raw);
  if(action==="delete"||action==="restore") {
    if(!fgCanDelete(actor))return respond({error:"Active approval tracking staff access is required to delete or restore tracking records."},403);
    const input=validateDeletionRequest(body);
    const result=await db.rpc("pqms_set_record_deleted",{p_module:"fg",p_actor:actor.id,p_id:input.id,p_expected:input.expectedVersion,p_deleted:action==="delete",p_reason:input.reason});
    if(result.error?.code==="40001")return respond({error:result.error.message},409);fail(result.error);
    return respond({row:result.data});
  }
  if (["provision-all", "staff-setup", "import"].includes(action)) {
    if (actor.role !== "Administrator") return respond({ error: "Administrator access is required." }, 403);
    if (action === "import") {
      const month = validFgMonth(body.month);
      if (!Array.isArray(body.rows) || body.rows.length > 250) throw new Error("Import up to 250 rows per request.");
      const rows = body.rows.map((row: { cells: unknown; sequence: number; source_row: number }) => ({ ...row, cells: validateFgCells(row.cells) }));
      const { data, error } = await db.rpc("fg_import_rows", { p_actor: actor.id, p_month: month, p_rows: rows, p_hash: body.hash, p_name: body.name, p_template_key: body.templateKey || "DEC", p_total: body.total });
      fail(error); return respond(data);
    }
    const { data: people, error } = await db.from("fg_staff").select("*").eq("active", true);
    fail(error);
    if (action === "provision-all") {
      for (const staff of (people || []) as FgStaff[]) await provisionStaff(db, staff);
      return respond({ provisioned: people?.length || 0 });
    }
    const staff = (people as FgStaff[]).find((person) => person.staff_id === body.staffId);
    if (!staff) throw new Error("Choose an active department profile.");
    await provisionStaff(db, staff);
    const { data, error: linkError } = await db.auth.admin.generateLink({ type: "recovery", email: staff.email });
    fail(linkError);
    return respond({ email: staff.email, setupUrl: `https://qa-premier-centre-group.vercel.app/?account=setup#pqms_setup=${encodeURIComponent(data.properties.hashed_token)}` });
  }
  if (!["create", "update"].includes(action)) return respond({ error: "Unknown Finished Goods operation." }, 400);
  const month = validFgMonth(body.month);
  let row: FgRow;
  if (action === "create") row = { id: crypto.randomUUID(), month, sequence: 0, cells: Array(19).fill(""), version: 0 };
  else {
    const { data, error } = await db.from("fg_tracking_rows").select("*").eq("id", body.id).single();
    fail(error); row = data as FgRow;
    if(row.deleted_at)return respond({error:"Restore this deleted record before editing it."},409);
    if (row.month !== month || row.version !== body.expectedVersion) return respond({ error: "Another account changed this batch. Refresh before retrying." }, 409);
  }
  const cells = applyFgChanges(row, actor, body.changes, body.reason, action === "create", body.editOtherResults ?? false);
  const { data, error } = await db.rpc("fg_write_row", { p_id: row.id, p_month: month, p_cells: cells, p_expected_version: row.version, p_actor: actor.id, p_reason: action === "create" ? "New batch registered" : body.reason });
  if (error?.code === "40001") return respond({ error: "Another account changed this batch. Refresh before retrying." }, 409);
  fail(error); return respond({ row: data });
}
