import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import type { Actor } from "../_shared/model.ts";
import { canUseCoa, coaDescriptionKey, validateCoaDraft, type CoaDraft } from "../_shared/coa-domain.ts";
import { validateDeletionRequest } from "../_shared/record-deletion.ts";
function fail(error: { message: string } | null) { if (error) throw new Error(error.message); }
export async function handleCoa(req: Request, db: SupabaseClient, actor: Actor, respond: (body: unknown, status?: number) => Response) {
  if (!canUseCoa(actor)) return respond({ error: "Certificate of Analysis access is required." },403);
  const url=new URL(req.url), action=url.searchParams.get("action") || "list";
  if (req.method === "GET") {
    if (action === "match") {
      const description=(url.searchParams.get("description") || "").slice(0,110), key=coaDescriptionKey(description);
      const exact=await db.from("coa_products").select("id,description,description_key,details,parameters,version").eq("description_key",key).maybeSingle(); fail(exact.error);
      const search=description.replace(/[^\p{L}\p{N} -]/gu,"").trim();
      const suggestions=search.length < 2 ? { data:[],error:null } : await db.from("coa_products").select("id,description").ilike("description",`%${search}%`).order("description").limit(8); fail(suggestions.error);
      return respond({ product:exact.data,suggestions:suggestions.data || [] });
    }
    if (action === "view") {
      const id=url.searchParams.get("id"); if (!id || !/^[a-f\d-]{36}$/i.test(id)) throw new Error("Choose a valid certificate.");
      const certificate=await db.from("coa_certificates").select("*").eq("id",id).single();fail(certificate.error);
      if(certificate.data.deleted_at) return respond({error:"Restore this deleted certificate before opening it."},409);
      const [product,audit]=await Promise.all([db.from("coa_products").select("id,description,description_key,details,parameters,version").eq("id",certificate.data.product_id).single(),db.from("coa_audit").select("id,actor_name,reason,created_at,before_certificate,after_certificate").eq("certificate_id",id).order("created_at",{ascending:false}).limit(100)]);fail(product.error);fail(audit.error);
      return respond({ certificate:certificate.data,product:product.data,audit:audit.data || [] });
    }
    if (action !== "list") return respond({ error:"Unknown certificate action." },400);
    const page=Math.max(1,Math.min(10000,Number(url.searchParams.get("page")) || 1));
    let query=db.from("coa_certificates").select("id,certificate_number,product_id,description,product_details,batch_details,parameters,version,created_at,updated_at,deleted_at",{count:"exact"});
    query=url.searchParams.get("deleted")==="true"?query.not("deleted_at","is",null):query.is("deleted_at",null);
    const search=(url.searchParams.get("search") || "").slice(0,100).replace(/[^\p{L}\p{N} _-]/gu,"").trim();
    if (search) query=query.or(`description.ilike.*${search}*,batch_details->>batchNo.ilike.*${search}*`);
    const rows=await query.order("updated_at",{ascending:false}).range((page-1)*25,page*25-1);fail(rows.error);
    return respond({ certificates:rows.data || [],count:rows.count || 0 });
  }
  const raw=await req.text();if(raw.length>30000) return respond({error:"Certificate request is too large."},413);
  if(action === "delete" || action === "restore") {
    const input=validateDeletionRequest(JSON.parse(raw));
    const result=await db.rpc("pqms_set_record_deleted",{p_module:"coa",p_actor:actor.id,p_id:input.id,p_expected:input.expectedVersion,p_deleted:action==="delete",p_reason:input.reason});
    if(result.error?.code==="40001")return respond({error:result.error.message},409);fail(result.error);
    return respond({certificate:result.data});
  }
  if (action !== "save") return respond({ error:"Unknown certificate action." },400);
  const input=validateCoaDraft(actor,JSON.parse(raw) as CoaDraft), id=input.id || crypto.randomUUID();
  const saved=await db.rpc("coa_write_certificate",{p_actor:actor.id,p_id:id,p_data:input});
  if(saved.error?.code === "40001") return respond({error:saved.error.message},409);fail(saved.error);
  return respond({certificate:saved.data});
}
