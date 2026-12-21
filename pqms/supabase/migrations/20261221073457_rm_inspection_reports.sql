-- Controlled G33-05 specifications and per-delivery reports, accessed through the authenticated Edge API.
create table public.rm_form_templates(id text primary key, data jsonb not null);
create table public.rm_specifications(
 id uuid primary key default gen_random_uuid(), material_id uuid references public.rm_materials(id), supplier_id uuid references public.rm_suppliers(id),
 revision integer not null default 1, status text not null default 'Draft' check(status in ('Draft','Approved','Superseded')),
 version integer not null default 1, data jsonb not null, template_id text not null references public.rm_form_templates(id),
 approved_by text, approved_at timestamptz, updated_at timestamptz not null default now()
);
create index rm_specifications_mapping_idx on public.rm_specifications(material_id,supplier_id,status);
create index rm_specifications_supplier_idx on public.rm_specifications(supplier_id);
create index rm_specifications_template_idx on public.rm_specifications(template_id);
create unique index rm_specifications_approved_idx on public.rm_specifications(material_id,supplier_id) where status='Approved';
create table public.rm_inspection_reports(
 id uuid primary key default gen_random_uuid(), record_id uuid not null unique references public.rm_records(id), specification_id uuid not null references public.rm_specifications(id),
 version integer not null default 1, status text not null default 'Draft' check(status in ('Draft','Approved','Quarantined','Rejected')),
 specification jsonb not null, receipt jsonb not null, data jsonb not null,
 released_by text, released_at timestamptz, updated_at timestamptz not null default now()
);
create index rm_inspection_reports_specification_idx on public.rm_inspection_reports(specification_id);
do $$ declare n text;begin foreach n in array array['rm_form_templates','rm_specifications','rm_inspection_reports'] loop
 execute format('alter table public.%I enable row level security',n);
 execute format('revoke all on public.%I from public,anon,authenticated',n);
 execute format('grant select,insert,update on public.%I to service_role',n);
end loop;end $$;
revoke update,delete on public.rm_form_templates from service_role;
create trigger rm_form_templates_immutable before update or delete on public.rm_form_templates for each row execute function private.immutable_audit();

create function private.rm_can_release(p_actor uuid) returns boolean language sql stable set search_path=public,private,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_actor and p.active and (p.role_id='QA Manager' or (p.role_id in ('Incoming Materials','QA Inspector','Administrator') and exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='rm-release' and u.allowed))) and not exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='disposition' and not u.allowed));
$$;
create function public.rm_read_specifications(p_actor uuid) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
begin perform private.rm_authorize(p_actor,'read');return jsonb_build_object('specifications',coalesce((select jsonb_agg(to_jsonb(s)-'template_id' order by s.data->>'materialName',s.revision desc) from public.rm_specifications s),'[]'::jsonb),'canRelease',private.rm_can_release(p_actor));end $$;

create function public.rm_save_specification(p_actor uuid,p_change jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare old_spec public.rm_specifications;next_spec public.rm_specifications;spec_data jsonb:=p_change->'data';param jsonb;mid uuid:=(p_change->>'materialId')::uuid;sid uuid:=(p_change->>'supplierId')::uuid;name_value text;begin
 name_value:=private.rm_authorize(p_actor,'master');
 perform pg_advisory_xact_lock(7616122107);
 select * into old_spec from public.rm_specifications where id=(p_change->>'id')::uuid for update;
 if old_spec.id is null or (p_change->>'version')::integer is distinct from old_spec.version then raise exception 'Specification changed. Refresh and retry';end if;
 if coalesce(length(trim(p_change->>'reason')),0) not between 5 and 2000 then raise exception 'Specification review reason is required';end if;
 if p_change->>'operation'='revise' then
  if old_spec.status<>'Approved' then raise exception 'Only approved specifications can be revised';end if;
  insert into public.rm_specifications(material_id,supplier_id,revision,data,template_id) values(old_spec.material_id,old_spec.supplier_id,old_spec.revision+1,old_spec.data,old_spec.template_id) returning * into next_spec;
 else
  if old_spec.status<>'Draft' then raise exception 'Create a new revision before changing an approved specification';end if;
  if not exists(select 1 from public.rm_material_suppliers m join public.rm_materials a on a.id=m.material_id join public.rm_suppliers s on s.id=m.supplier_id where m.material_id=mid and m.supplier_id=sid and m.active and a.active and s.active and s.approval='Approved') then raise exception 'Select an active material and its approved supplier';end if;
  if jsonb_typeof(spec_data)<>'object' or coalesce(length(trim(spec_data->>'materialName')),0) not between 1 and 300 or coalesce(length(trim(spec_data->>'manufacturer')),0) not between 1 and 2000 or coalesce(length(trim(spec_data->>'itemCode')),0) not between 1 and 80 or jsonb_typeof(spec_data->'parameters')<>'array' or jsonb_array_length(spec_data->'parameters') not between 1 and 100 or length(spec_data::text)>100000 then raise exception 'Complete the material, manufacturer, item code and parameters';end if;
  if (select count(*) from jsonb_array_elements(spec_data->'parameters'))<>(select count(distinct p->>'id') from jsonb_array_elements(spec_data->'parameters') p) then raise exception 'Parameter IDs must be unique';end if;
  for param in select value from jsonb_array_elements(spec_data->'parameters') loop
   if coalesce(length(trim(param->>'id')),0) not between 1 and 80 or coalesce(length(trim(param->>'name')),0) not between 1 and 300 or coalesce(param->>'row','')!~'^[0-9]+$' or (param->>'row')::integer not between 1 and 200 then raise exception 'Invalid specification parameter';end if;
   if (param->>'min' is not null and jsonb_typeof(param->'min')<>'number') or (param->>'max' is not null and jsonb_typeof(param->'max')<>'number') or (param->>'min')::numeric>(param->>'max')::numeric then raise exception 'Invalid numeric limits';end if;
  end loop;
  -- Keep the imported template's row identities and provenance. Reviewed text and limits may change.
  if (select jsonb_agg(p->>'id' order by p->>'id') from jsonb_array_elements(spec_data->'parameters') p) is distinct from (select jsonb_agg(p->>'id' order by p->>'id') from jsonb_array_elements(old_spec.data->'parameters') p) then raise exception 'Preserve the template parameter rows';end if;
  spec_data:=spec_data||jsonb_build_object('sourceSheet',old_spec.data->>'sourceSheet','sourceFile',old_spec.data->>'sourceFile','formNumber',old_spec.data->>'formNumber','effectiveDate',old_spec.data->>'effectiveDate');
  if p_change->>'operation'='approve' then
   update public.rm_specifications set status='Superseded',version=version+1 where material_id=mid and supplier_id=sid and status='Approved';
  elsif p_change->>'operation'<>'save' then raise exception 'Invalid specification operation';end if;
  update public.rm_specifications set material_id=mid,supplier_id=sid,data=spec_data,revision=greatest(old_spec.revision,coalesce((select max(revision)+1 from public.rm_specifications where material_id=mid and supplier_id=sid and id<>old_spec.id and status<>'Draft'),1)),status=case when p_change->>'operation'='approve' then 'Approved' else 'Draft' end,approved_by=case when p_change->>'operation'='approve' then name_value else null end,approved_at=case when p_change->>'operation'='approve' then now() else null end,version=version+1,updated_at=now() where id=old_spec.id returning * into next_spec;
 end if;
 perform private.rm_log(p_actor,'specification',next_spec.id::text,'Specification '||(p_change->>'operation'),trim(p_change->>'reason'),to_jsonb(old_spec),to_jsonb(next_spec));return to_jsonb(next_spec)-'template_id';
end $$;

create function public.rm_read_report(p_actor uuid,p_record uuid) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
declare receipt public.rm_records;report public.rm_inspection_reports;begin
 select * into receipt from public.rm_records where id=p_record;
 if receipt.id is null then raise exception 'Delivery not found';end if;
 perform private.rm_authorize(p_actor,'read',receipt.plant_id);
 select * into report from public.rm_inspection_reports where record_id=p_record;
 return jsonb_build_object('report',case when report.id is null then null else to_jsonb(report) end,'record',(select to_jsonb(r) from public.rm_register_view r where id=p_record),'canRelease',private.rm_can_release(p_actor),'audit',coalesce((select jsonb_agg(a order by a.created_at desc) from (select actor_name,action,reason,created_at from public.rm_audit where entity_type='inspection-report' and entity_id=p_record::text order by created_at desc limit 100) a),'[]'::jsonb));
end $$;

create function public.rm_save_report(p_actor uuid,p_change jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare receipt public.rm_records;old_report public.rm_inspection_reports;next_report public.rm_inspection_reports;spec public.rm_specifications;payload jsonb:=p_change->'data';param jsonb;result jsonb;actual text;actual_number numeric;target text:=p_change->>'operation';actor_name text;snapshot jsonb;begin
 select * into receipt from public.rm_records where id=(p_change->>'recordId')::uuid for update;
 if receipt.id is null then raise exception 'Delivery not found';end if;
 actor_name:=private.rm_authorize(p_actor,'inspection',receipt.plant_id);
 if receipt.voided or receipt.lot_id is not null then raise exception 'Voided deliveries and deliveries in the existing QA workflow cannot use this report';end if;
 if (p_change->>'recordVersion')::integer is distinct from receipt.version then raise exception 'Delivery changed. Refresh before saving';end if;
 select * into old_report from public.rm_inspection_reports where record_id=receipt.id for update;
 if coalesce(old_report.version,0) is distinct from (p_change->>'version')::integer then raise exception 'Report changed. Refresh and retry';end if;
 if target not in ('save','release','quarantine','reject','reopen') then raise exception 'Invalid report operation';end if;
 if target='reopen' then
  if old_report.id is null or old_report.status='Draft' or not private.rm_can_release(p_actor) or coalesce(length(trim(p_change->>'reason')),0) not between 5 and 2000 then raise exception 'Release access and a correction reason are required';end if;
  update public.rm_inspection_reports set status='Draft',version=version+1,released_by=null,released_at=null,updated_at=now() where id=old_report.id returning * into next_report;
 else
  if old_report.id is not null and old_report.status<>'Draft' then raise exception 'Reopen with a correction reason before editing a final report';end if;
  select * into spec from public.rm_specifications where id=(p_change->>'specificationId')::uuid for share;
  if spec.id is null or (old_report.id is null and spec.status<>'Approved') or spec.material_id is distinct from receipt.material_id or spec.supplier_id is distinct from receipt.supplier_id then raise exception 'Select the approved specification for this material and supplier';end if;
  if old_report.id is not null and old_report.specification_id<>spec.id then raise exception 'This report keeps its original specification revision';end if;
  -- A superseded revision may remain in a saved report; its approved snapshot remains authoritative.
  snapshot:=case when old_report.id is null then to_jsonb(spec)-'template_id' else old_report.specification end;
  if jsonb_typeof(payload)<>'object' or not(payload ?& array['samplingSize','coaReceived','coaVerified','coaReference','remarks','results','allConformUsed']) or jsonb_typeof(payload->'results')<>'object' or jsonb_typeof(payload->'coaReceived')<>'boolean' or jsonb_typeof(payload->'coaVerified')<>'boolean' or jsonb_typeof(payload->'allConformUsed')<>'boolean' or length(payload::text)>100000 or length(payload->>'samplingSize')>200 or length(payload->>'remarks')>4000 or length(payload->>'coaReference')>1000 then raise exception 'Invalid inspection report data';end if;
  if (payload->>'coaVerified')::boolean and (not(payload->>'coaReceived')::boolean or coalesce(length(trim(payload->>'coaReference')),0)=0) then raise exception 'COA verification requires receipt and a reference';end if;
  if exists(select 1 from jsonb_object_keys(payload->'results') k where not exists(select 1 from jsonb_array_elements(snapshot->'data'->'parameters') p where p->>'id'=k)) then raise exception 'Unknown report parameter';end if;
  for param in select value from jsonb_array_elements(snapshot->'data'->'parameters') loop
   result:=payload->'results'->(param->>'id');
   if result is not null and (jsonb_typeof(result)<>'object' or coalesce(result->>'conformity','?') not in ('','Conform','Not Conform') or jsonb_typeof(result->'actual')<>'string' or length(result->>'actual')>1000) then raise exception 'Invalid parameter result';end if;
   if target='release' then
    if coalesce(result->>'conformity','')<>'Conform' then raise exception 'Every parameter must conform before release: %',param->>'name';end if;
    actual:=trim(coalesce(result->>'actual',''));
    if actual<>'' and (param->>'min' is not null or param->>'max' is not null) then
     if actual!~'^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' then raise exception 'Enter a numeric actual value for %',param->>'name';end if;
     actual_number:=actual::numeric;
     if actual_number<(param->>'min')::numeric or actual_number>(param->>'max')::numeric then raise exception 'Out-of-spec result blocks release: %',param->>'name';end if;
    end if;
   end if;
  end loop;
  if target<>'save' then
   if not private.rm_can_release(p_actor) then raise exception 'Incoming material release access is required';end if;
   if target='release' then
    if coalesce(length(trim(payload->>'samplingSize')),0)=0 then raise exception 'Sampling size is required';end if;
    if receipt.data->>'quantity' is null or (receipt.data->>'quantity')::numeric<=0 or coalesce(trim(receipt.data->>'deliveryOrder'),'')='' or coalesce(trim(receipt.data->>'lotNumber'),'')='' then raise exception 'Complete delivery quantity, D/O and lot details before release';end if;
    if nullif(receipt.data->>'expiry','')::date < (now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'Expired material cannot be released';end if;
    if exists(select 1 from jsonb_array_elements(snapshot->'data'->'parameters') p where p->>'method' ilike '%COA%') and (not(payload->>'coaReceived')::boolean or not(payload->>'coaVerified')::boolean or coalesce(trim(payload->>'coaReference'),'')='') then raise exception 'Verify the supplier COA and enter its reference before release';end if;
    if not exists(select 1 from public.rm_suppliers where id=receipt.supplier_id and active and approval='Approved') then raise exception 'Supplier must remain approved for release';end if;
   elsif coalesce(length(trim(payload->>'remarks')),0)<5 then raise exception 'Enter the reason for quarantine or rejection';end if;
  end if;
  insert into public.rm_inspection_reports(record_id,specification_id,specification,receipt,data,status,released_by,released_at)
  values(receipt.id,spec.id,snapshot,case when old_report.id is null then (select to_jsonb(r) from public.rm_register_view r where r.id=receipt.id) else old_report.receipt end,payload,case target when 'release' then 'Approved' when 'quarantine' then 'Quarantined' when 'reject' then 'Rejected' else 'Draft' end,case when target<>'save' then actor_name else null end,case when target<>'save' then now() else null end)
  on conflict(record_id) do update set data=excluded.data,status=excluded.status,released_by=excluded.released_by,released_at=excluded.released_at,version=rm_inspection_reports.version+1,updated_at=now() returning * into next_report;
 end if;
 perform private.rm_log(p_actor,'inspection-report',receipt.id::text,'Report '||target,coalesce(nullif(trim(p_change->>'reason'),''),'Inspection report '||target),to_jsonb(old_report),to_jsonb(next_report));
 return to_jsonb(next_report);
end $$;

create function private.rm_protect_report_receipt() returns trigger language plpgsql set search_path=public,private,pg_temp as $$
begin
 if exists(select 1 from public.rm_inspection_reports where record_id=old.id) and (new.material_id is distinct from old.material_id or new.supplier_id is distinct from old.supplier_id or new.plant_id is distinct from old.plant_id or new.received_date is distinct from old.received_date or new.lot_id is distinct from old.lot_id or new.voided is distinct from old.voided or (new.data-array['remarks','reason','sign','signerId','signedAt']) is distinct from (old.data-array['remarks','reason','sign','signerId','signedAt'])) then raise exception 'An inspection report preserves these delivery details. Use the report for inspection results and disposition';end if;
 return new;
end $$;
create trigger rm_protect_report_receipt before update on public.rm_records for each row execute function private.rm_protect_report_receipt();

create or replace view public.rm_register_view with(security_invoker=true) as select r.*,
 case when r.voided then 'Voided' when q.status='Approved' then 'Approved' when q.status='Rejected' then 'Rejected' when q.status='Quarantined' then 'On hold' when q.id is not null then 'Under testing' when l.status='Approved' then 'Approved' when l.status='Rejected' then 'Rejected' when l.status='Quarantined' or r.data->>'coa'='Not acceptable' then 'On hold' when l.status in ('Pending testing','Testing in progress','Awaiting review','Re-sampling') then 'Under testing' else 'Pending inspection' end as status,
 case when q.id is not null then case when (q.data->>'coaVerified')::boolean then 'Verified' else 'Pending verification' end else coalesce((select case d->>'result' when 'Verified' then 'Verified' when 'Failed' then 'Not acceptable' else 'Pending verification' end from jsonb_array_elements(l.payload->'documents') d where d->>'name'='COA / COC' limit 1),r.data->>'coa') end as coa,
 coalesce((q.data->>'coaReceived')::boolean,(l.payload->>'coa')::boolean,(r.data->>'coaPresent')::boolean,false) as coa_document_present,
 q.id as report_id,q.status as report_status
 from public.rm_records r left join public.inspection_lots l on l.id=r.lot_id left join public.rm_inspection_reports q on q.record_id=r.id;

revoke all on function private.rm_can_release(uuid),private.rm_protect_report_receipt(),public.rm_read_specifications(uuid),public.rm_save_specification(uuid,jsonb),public.rm_read_report(uuid,uuid),public.rm_save_report(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.rm_can_release(uuid),private.rm_protect_report_receipt(),public.rm_read_specifications(uuid),public.rm_save_specification(uuid,jsonb),public.rm_read_report(uuid,uuid),public.rm_save_report(uuid,jsonb) to service_role;
