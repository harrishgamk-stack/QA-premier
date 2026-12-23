import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import type { Actor, State } from "../_shared/model.ts";
import { execute } from "../_shared/engine.ts";
import { validateRmCoaInput } from '../_shared/rm-coa-domain.ts';
import { rmFormLayoutId, rmFormMerges } from '../_shared/rm-form-layout.ts';
import {
  rmCanRead,
  rmCanWrite,
  rmDate,
  rmParseQuantity,
  rmText,
  validateRmDraft,
  type RmBootstrap,
  type RmDraft,
  type RmRecord,
} from "../_shared/rm-domain.ts";
const check = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};
async function evidenceBlob(db:SupabaseClient,record:RmRecord,a:{path:string;name:string;size:number;mime:string}) {
  if(!a||typeof a.path!=="string"||!a.path.startsWith(`${record.plant_id}/rm-${record.id}/`)||!/^[-a-f0-9]{36}$/.test(a.path.split('/').at(-1)||'')||typeof a.name!=="string"||!a.name.trim()||a.name.length>200||!["application/pdf","image/png","image/jpeg"].includes(a.mime)||!Number.isSafeInteger(a.size)||a.size<1||a.size>10485760)throw new Error("Invalid report document.");
  const blob=await db.storage.from("qa-documents").download(a.path);check(blob.error);
  if(!blob.data||blob.data.size!==a.size||blob.data.type!==a.mime)throw new Error("Document metadata does not match uploaded evidence.");
  const b=new Uint8Array(await blob.data.slice(0,8).arrayBuffer());
  if(!(a.mime==='application/pdf'?String.fromCharCode(...b.slice(0,5))==='%PDF-':a.mime==='image/png'?b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71:b[0]===255&&b[1]===216&&b[2]===255))throw new Error("Document content does not match its file type.");
  return blob.data;
}
export async function handleRawMaterials(
  req: Request,
  db: SupabaseClient,
  actor: Actor,
  respond: (body: unknown, status?: number) => Response,
): Promise<Response> {
  if (!rmCanRead(actor))
    return respond({ error: "Incoming QA plant access is required." }, 403);
  const action = new URL(req.url).searchParams.get("action") || "list";
  const rpc = async <T>(
    name: string,
    parameters: Record<string, unknown> = {},
  ): Promise<T> => {
    const { data, error } = await db.rpc(name, {
      p_actor: actor.id,
      ...parameters,
    });
    check(error);
    return data as T;
  };
  if (req.method === "GET") {
    const query = new URL(req.url).searchParams;
    if (action === "bootstrap") return respond(await rpc("rm_bootstrap"));
    if (action === "specifications") return respond(await rpc("rm_read_specifications"));
    if (action === "report") return respond(await rpc("rm_read_report",{p_record:rmText(query.get("id"),"Delivery ID",36)}));
    if (action === "report-document") {
      const r=await rpc<{report:{data:{attachments?:{path:string}[]}}|null}>("rm_read_report",{p_record:rmText(query.get("id"),"Delivery ID",36)});
      const path=rmText(query.get("path"),"Document path",300);
      if(!r.report?.data.attachments?.some(a=>a.path===path)) throw new Error("Document is not attached to this saved report.");
      const result=await db.storage.from("qa-documents").createSignedUrl(path,60);check(result.error);
      return respond({url:result.data!.signedUrl});
    }
    if (action === "report-template") {
      const result=await rpc<{report:{specification_id:string}|null}>("rm_read_report",{p_record:rmText(query.get("id"),"Delivery ID",36)});
      if(!result.report) throw new Error("Save the report before downloading.");
      const spec=await db.from("rm_specifications").select("template_id").eq("id",result.report.specification_id).single();check(spec.error);
      const template=await db.from("rm_form_templates").select("data").eq("id",spec.data!.template_id).single();check(template.error);
      const manifest=await db.from("rm_form_templates").select("data").eq("id",rmFormLayoutId).maybeSingle();check(manifest.error);
      const layout=manifest.data?.data?.templates?.[spec.data!.template_id];
      if(layout&&layout.sheet!==template.data!.data.sheet)throw new Error('The original form layout does not match this template.');
      return respond({...template.data!.data,...(layout?{merges:rmFormMerges(layout.merges),printArea:layout.printArea}:{})});
    }
    if (action === "number-state")
      return respond(
        await rpc("rm_number_state", {
          p_date: rmDate(query.get("date"), "Received date"),
        }),
      );
    if (action === "list") {
      const from = query.get("from") || "",
        to = query.get("to") || "";
      rmDate(from, "From date", true);
      rmDate(to, "To date", true);
      if (from && to && from > to)
        throw new Error("From date must be before To date.");
      return respond(
        await rpc("rm_read_register", {
          p_filter: {
            from,
            to,
            search: (query.get("search") || "").slice(0, 200),
            plant: query.get("plant") || "",
            status: query.get("status") || "",
            page: Math.max(1, Math.floor(Number(query.get("page")) || 1)),
            size: Math.min(
              1000,
              Math.max(1, Math.floor(Number(query.get("size")) || 50)),
            ),
          },
        }),
      );
    }
    if (action === "view") {
      const id = rmText(query.get("id"), "Register ID", 36);
      if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Invalid record.");
      const { data: record, error } = await db
        .from("rm_register_view")
        .select("*")
        .eq("id", id)
        .in(
          "plant_id",
          actor.plants.map((plant) => (plant === "Plant A" ? "A" : "C")),
        )
        .single();
      check(error);
      const history = await db
        .from("rm_audit")
        .select(
          "id,entity_type,entity_id,action,actor_name,reason,before_data,after_data,created_at",
        )
        .eq("entity_type", "record")
        .eq("entity_id", id)
        .order("created_at", { ascending: false })
        .limit(100);
      check(history.error);
      return respond({ record, audit: history.data || [] });
    }
    throw new Error("Unknown incoming register read.");
  }
  const raw = await req.text();
  if (raw.length > 2_000_000)
    return respond({ error: "Submit smaller import batches." }, 413);
  const body = JSON.parse(raw);
  if(action === "specification-save") return respond(await rpc("rm_save_specification",{p_change:body}));
  if(action === "coa-template-create") {
    if(!rmCanWrite(actor))return respond({error:"Incoming inspection write access is required."},403);
    const r=await rpc<{record:RmRecord}>("rm_read_report",{p_record:body.recordId});
    const reviewed=validateRmCoaInput(body.input),blob=await evidenceBlob(db,r.record,body.source);
    const fileHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
    const source={path:body.source.path,name:body.source.name,mime:body.source.mime,size:body.source.size,method:body.source.method,fileHash};
    return respond(await rpc('rm_create_coa_template',{p_record:body.recordId,p_data:{...reviewed,reviewed:true,source}}));
  }
  if(action === "report-upload") {
    if(!rmCanWrite(actor))return respond({error:"Incoming inspection write access is required."},403);
    const permission=await db.from('user_permissions').select('allowed').eq('user_id',actor.id).eq('permission','register').maybeSingle();check(permission.error);
    if(permission.data?.allowed===false)return respond({error:'Incoming inspection write access has been restricted.'},403);
    const r=await rpc<{record:RmRecord;report:{status:string}|null}>("rm_read_report",{p_record:body.recordId});
    if(r.record.voided||r.record.lot_id||(r.report&&r.report.status!=="Draft"))throw new Error("This report cannot accept new documents.");
    if(!["application/pdf","image/png","image/jpeg"].includes(body.mime)||!Number.isSafeInteger(body.size)||body.size<1||body.size>10485760)throw new Error("Choose a PDF, PNG or JPEG up to 10 MB.");
    const path=`${r.record.plant_id}/rm-${r.record.id}/${crypto.randomUUID()}`;
    const uploaded=await db.storage.from("qa-documents").createSignedUploadUrl(path);check(uploaded.error);
    return respond({path,token:uploaded.data!.token});
  }
  if(action === "report-save") {
    if(body.operation!=="reopen"&&body.data?.attachments!==undefined){
      if(!Array.isArray(body.data.attachments)||body.data.attachments.length>10)throw new Error("Attach at most ten documents.");
      const r=await rpc<{record:RmRecord}>("rm_read_report",{p_record:body.recordId});
      for(const a of body.data.attachments){
        await evidenceBlob(db,r.record,a);
      }
    }
    return respond(await rpc("rm_save_report",{p_change:body}));
  }
  if (action === "link-supplier") return respond(await rpc("rm_link_material_supplier",{
    p_material:body.materialId,p_supplier:body.supplierId,p_version:body.version,p_reason:rmText(body.reason,"Supplier link reference / reason",2000),
  }));
  if (action === "approve-supplier") return respond(await rpc("rm_approve_supplier",{
    p_id:body.id,p_version:body.version,p_reason:rmText(body.reason,"Approval reference / reason",2000),
  }));
  if (action === "set-number")
    return respond(
      await rpc("rm_set_next_number", {
        p_date: rmDate(body.date, "Received date"),
        p_number: rmText(body.number, "Next analysis number", 100),
        p_version: body.version,
        p_reason: rmText(body.reason, "Reason", 2000),
      }),
    );
  if (action === "configure") {
    if (actor.role !== "Administrator")
      return respond({ error: "Administrator setup access is required." }, 403);
    if (
      !Number.isSafeInteger(body.next_number) ||
      body.next_number < 1 ||
      !Number.isInteger(body.width) ||
      body.width < 1 ||
      body.width > 15
    )
      throw new Error("Enter a valid next analysis number and minimum digits.");
    rmText(body.reason, "Configuration reason", 2000);
    return respond(await rpc("rm_configure", { p_data: body }));
  }
  if (action === "master")
    return respond(
      await rpc("rm_write_master", { p_kind: body.kind, p_data: body.data }),
    );
  if (action === "import-masters")
    return respond(
      await rpc("rm_import_masters", {
        p_rows: body.rows,
        p_hash: body.hash,
        p_name: body.name,
      }),
    );
  if (!rmCanWrite(actor))
    return respond({ error: "Authorized QA access is required." }, 403);
  if (action === "reserved-numbers")
    return respond(
      await rpc("rm_reserved_numbers", { p_numbers: body.numbers }),
    );
  if (action === "save") {
    const master = await rpc<RmBootstrap>("rm_bootstrap");
    let prior: RmRecord | undefined;
    if (body.version > 0) {
      const previous = await db
        .from("rm_register_view")
        .select("*")
        .eq("id", body.id)
        .in(
          "plant_id",
          actor.plants.map((plant) => (plant === "Plant A" ? "A" : "C")),
        )
        .single();
      check(previous.error);
      prior = previous.data as RmRecord;
    }
    const draft = validateRmDraft(actor, body as RmDraft, master, prior);
    return respond({ record: await rpc("rm_save_record", { p_data: draft }) });
  }
  if (action === "void")
    return respond(
      await rpc("rm_void_record", {
        p_id: body.id,
        p_version: body.version,
        p_reason: body.reason,
      }),
    );
  if (action === "import")
    return respond(
      await rpc("rm_import_records", {
        p_rows: body.rows,
        p_hash: body.hash,
        p_name: body.name,
      }),
    );
  if (action === "inspection") {
    const recordResult = await db
      .from("rm_register_view")
      .select("*")
      .eq("id", body.id)
      .in(
        "plant_id",
        actor.plants.map((plant) => (plant === "Plant A" ? "A" : "C")),
      )
      .single();
    check(recordResult.error);
    const record = recordResult.data as RmRecord;
    if (record.voided || record.lot_id)
      throw new Error("This record is voided or already has an inspection.");
    const workflow = await db
      .from("workflow_state")
      .select("version,state")
      .eq("id", 1)
      .single();
    check(workflow.error);
    const old = workflow.data!;
    const d = record.data;
    if (
      d.quantity === null ||
      d.quantity <= 0 ||
      !d.deliveryOrder ||
      !d.lotNumber
    )
      throw new Error(
        "Correct the missing historical quantity, D/O and lot details before starting an inspection.",
      );
    const next = execute(old.state as State, actor, {
      type: "register-raw-inspection",
      data: {
        rawRegisterId: record.id,
        analysisNumber: record.analysis_no,
        grn: rmText(body.grn, "GRN"),
        line: rmText(body.line, "Material line"),
        po: body.po || "",
        deliveryOrder: d.deliveryOrder,
        code: d.material.code,
        name: d.material.name,
        category: "RM",
        supplier: d.supplier.name,
        batch: d.lotNumber,
        quantity: d.quantity,
        uom: rmParseQuantity(d.quantityText || "")?.uom || d.material.uom,
        received: record.received_date,
        manufactured: rmDate(body.manufactured, "Manufacturing date", true),
        expires: d.expiry,
        plant: record.plant_id === "A" ? "Plant A" : "Plant C",
        coa: d.coaPresent,
        sds: body.sds === true,
      },
    });
    const lot = next.lots.find((lot) => lot.rawRegisterId === record.id)!;
    await rpc("rm_link_inspection", {
      p_id: record.id,
      p_record_version: body.version,
      p_expected_version: old.version,
      p_state: next,
      p_lot_id: lot.id,
    });
    return respond({ lotId: lot.id });
  }
  throw new Error("Unknown incoming register operation.");
}
