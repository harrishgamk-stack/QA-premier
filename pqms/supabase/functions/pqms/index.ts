import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { execute, visibleState } from "../_shared/engine.ts";
import { emptyState, type Actor, type State } from "../_shared/model.ts";
import { isIncomingOnly, canAccessApiModule, hasIncomingMaterialsAccess, incomingMaterialCommands } from "../_shared/module-access.ts";
import { handleFinishedGoods } from "./fg.ts";
import { handleUserAccess } from "./access.ts";
import { handleCoa } from "./coa.ts";
import { handleRawMaterials } from "./rm.ts";

// Supabase injects server credentials into the Edge runtime, never the frontend.
const url = Deno.env.get("SUPABASE_URL")!;
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const key = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !key) throw new Error("Supabase Edge credentials are unavailable.");
const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedOrigins = (Deno.env.get("PQMS_ALLOWED_ORIGINS") ||
  "https://qa-premier-centre-group.vercel.app,https://premier-quality-management-pcgroup.harrishthemillionare.chatgpt.site")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const permitted = allowedOrigins.includes(origin);
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
    ...(permitted
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Headers":
            "authorization, apikey, content-type, x-client-info",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        }
      : {}),
  };
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });
  if (origin && !permitted)
    return respond({ error: "Origin is not authorized." }, 403);
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (!["GET", "POST"].includes(req.method))
    return respond({ error: "Method not allowed." }, 405);
  try {
    const token = (req.headers.get("authorization") || "").replace(
      /^Bearer\s+/i,
      "",
    );
    if (!token)
      return respond({ error: "Sign in with an authorized account." }, 401);
    const {
      data: { user },
      error: authError,
    } = await db.auth.getUser(token);
    if (authError || !user)
      return respond(
        { error: "Session is invalid. Please sign in again." },
        401,
      );
    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("id,display_name,role_id,active,can_manage_users")
      .eq("id", user.id)
      .single();
    if (profileError || !profile?.active)
      return respond(
        { error: "Your account has not been provisioned or is inactive." },
        403,
      );
    const { data: grants, error: grantError } = await db
      .from("user_plant_access")
      .select("plant_id")
      .eq("user_id", user.id);
    if (grantError || (!grants?.length && !["Finished Goods","Certificate of Analysis"].includes(profile.role_id)))
      return respond({ error: "No plant access has been assigned." }, 403);
    const actor: Actor = {
      id: user.id,
      name: profile.display_name,
      role: profile.role_id,
      plants: (grants || []).map((g) => (g.plant_id === "A" ? "Plant A" : "Plant C")),
      canManageUsers: profile.can_manage_users,
    };
    if(isIncomingOnly(actor)){
      const grant=await db.from("user_permissions").select("allowed").eq("user_id",user.id).eq("permission","incoming-materials").maybeSingle();
      if(grant.error)throw new Error("Incoming Materials permissions are unavailable.");
      actor.incomingMaterials=grant.data?.allowed===true;
    }
    const requestedModule = new URL(req.url).searchParams.get("module") || "";
    if (!canAccessApiModule(actor,requestedModule,req.method)) return respond({error:"This account can access only its assigned Raw Materials and Incoming Materials workspaces."},403);
    if (isIncomingOnly(actor)) {
      actor.canManageUsers=false;actor.certificateOfAnalysis=false;
      if (!requestedModule && !hasIncomingMaterialsAccess(actor)) return respond({actor,state:emptyState()});
      if(requestedModule==="rm")return await handleRawMaterials(req,db,actor,respond);
    }
    if(!isIncomingOnly(actor)){
    const { data: fgStaff, error: fgStaffError } = await db.from("fg_staff").select("staff_id,department,sections").eq("user_id", user.id).eq("active", true).maybeSingle();
    if (fgStaffError) throw new Error("Finished Goods repository is unavailable. Apply the database migration.");
    if (fgStaff) actor.finishedGoods = { staffId: fgStaff.staff_id, department: fgStaff.department, sections: fgStaff.sections };
    const { data:coaPermission,error:coaPermissionError }=await db.from("user_permissions").select("allowed").eq("user_id",user.id).eq("permission","coa").maybeSingle();
    if(coaPermissionError)throw new Error("Certificate permissions are unavailable.");
    actor.certificateOfAnalysis=["Administrator","Certificate of Analysis"].includes(actor.role) || coaPermission?.allowed === true;
    }
    if (new URL(req.url).searchParams.get("module") === "rm") return await handleRawMaterials(req,db,actor,respond);
    if (new URL(req.url).searchParams.get("module") === "coa") return await handleCoa(req, db, actor, respond);
    if (new URL(req.url).searchParams.get("module") === "access") return await handleUserAccess(req, db, actor, respond);
    if (new URL(req.url).searchParams.get("module") === "fg") return await handleFinishedGoods(req, db, actor, respond);
    const { data: row, error: readError } = await db
      .from("workflow_state")
      .select("version,state")
      .eq("id", 1)
      .single();
    if (readError || !row)
      throw new Error(
        "Repository is unavailable. Apply the PQMS database migration.",
      );
    const state = row.state as State;
    if (req.method === "GET")
      return respond({ actor, state: visibleState(state, actor) });
    const raw = await req.text();
    if (raw.length > 2_000_000)
      return respond({ error: "Request is too large." }, 413);
    const { command, expectedVersion } = JSON.parse(raw);
    if (
      !command ||
      typeof command.type !== "string" ||
      !Number.isInteger(expectedVersion)
    )
      return respond({ error: "Invalid command envelope." }, 400);
    if(isIncomingOnly(actor)&&!(incomingMaterialCommands as readonly string[]).includes(command.type))return respond({error:"Only incoming receipt and document operations are allowed."},403);
    if (expectedVersion !== row.version)
      return respond(
        {
          error:
            "Another account changed the workspace. Refresh before retrying.",
        },
        409,
      );
    if(command.type==="register-raw-inspection")return respond({error:"Start this inspection from the Raw Material Incoming Register."},403);
    const { data: permissions, error: permissionError } = await db
      .from("user_permissions")
      .select("permission,allowed")
      .eq("user_id", user.id)
      .eq("permission", command.type);
    if (permissionError) throw permissionError;
    if (permissions?.some((p) => !p.allowed))
      return respond(
        { error: "This operation has been restricted for your account." },
        403,
      );
    if (command.type === "assign") {
      const lot = state.lots.find((l) => l.id === command.id),
        target = command.data?.assigned;
      const { data: assignee } = await db
        .from("profiles")
        .select("id,role_id,active")
        .eq("id", target)
        .single();
      const { data: access } = await db
        .from("user_plant_access")
        .select("plant_id")
        .eq("user_id", target);
      if (
        !lot ||
        !assignee?.active ||
        !["QA Manager", "QA Inspector", "Laboratory"].includes(
          assignee.role_id,
        ) ||
        !access?.some(
          (g) => g.plant_id === (lot.plant === "Plant A" ? "A" : "C"),
        )
      )
        throw new Error(
          "Assignee must be an active QA/laboratory account with access to this plant.",
        );
    }
    if (command.type === "attachment") {
      const l = state.lots.find((l) => l.id === command.id),
        d = command.data;
      if (
        !l ||
        !actor.plants.includes(l.plant) ||
        d.path !== `${l.plant === "Plant A" ? "A" : "C"}/${d.attachmentId}`
      )
        throw new Error("Invalid attachment path.");
      const { data: blob, error } = await db.storage
        .from("qa-documents")
        .download(d.path);
      if (error || !blob) throw new Error("Uploaded evidence is unavailable.");
      if (blob.size !== d.size || blob.type !== d.mime || blob.size > 10485760)
        throw new Error("File metadata does not match uploaded content.");
      const b = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      const valid =
        d.mime === "application/pdf"
          ? String.fromCharCode(...b.slice(0, 5)) === "%PDF-"
          : d.mime === "image/png"
            ? b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71
            : d.mime === "image/jpeg" &&
              b[0] === 255 &&
              b[1] === 216 &&
              b[2] === 255;
      if (!valid) throw new Error("Invalid PDF / image content.");
    }
    const next = execute(state, actor, command);
    const { error: writeError } = await db.rpc("pqms_commit", {
      p_expected_version: expectedVersion,
      p_state: next,
      p_actor: user.id,
    });
    if (writeError) {
      if (writeError.code === "40001")
        return respond({ error: "Workspace changed. Refresh and retry." }, 409);
      throw writeError;
    }
    return respond({ actor, state: visibleState(next, actor) });
  } catch (error) {
    console.error(
      "PQMS operation rejected",
      error instanceof Error ? error.message : "Unknown error",
    );
    return respond(
      {
        error:
          error instanceof Error
            ? error.message
            : "Operation could not be completed.",
      },
      400,
    );
  }
});
