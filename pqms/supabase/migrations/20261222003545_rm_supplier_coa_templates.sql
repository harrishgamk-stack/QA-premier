-- Reusable material/supplier specifications reviewed directly by the incoming operator.
create unique index rm_coa_templates_dedup_idx on public.rm_specifications(material_id,supplier_id,(data->>'contentHash')) where data ? 'coaSource';
create function public.rm_create_coa_template(p_actor uuid,p_record uuid,p_data jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare receipt public.rm_records;base public.rm_specifications;saved public.rm_specifications;person text;source jsonb:=p_data->'source';details jsonb:=p_data->'details';param jsonb;params jsonb:='[]'::jsonb;hash text;draft jsonb;idx integer:=0;rev integer;begin
 select * into receipt from public.rm_records where id=p_record for update;
 if receipt.id is null or receipt.voided or receipt.lot_id is not null then raise exception 'Choose an active incoming delivery for this COA';end if;
 person:=private.rm_authorize(p_actor,'inspection',receipt.plant_id);
 if coalesce(p_data->>'reviewed','')<>'true' then raise exception 'Review the extracted details and specifications before saving';end if;
 if exists(select 1 from public.rm_inspection_reports where record_id=p_record and status<>'Draft') then raise exception 'Final reports cannot change their template';end if;
 if length(p_data::text)>500000 or jsonb_typeof(details)<>'object' or coalesce(length(trim(details->>'materialName')),0) not between 1 and 300 or coalesce(jsonb_typeof(p_data->'parameters'),'')<>'array' or jsonb_array_length(p_data->'parameters') not between 1 and 100 then raise exception 'Material name and 1-100 reviewed parameters are required';end if;
 if coalesce(source->>'path','') not like receipt.plant_id||'/rm-'||receipt.id::text||'/%' or coalesce(source->>'fileHash','')!~'^[a-f0-9]{64}$' or coalesce(length(source->>'name'),0) not between 1 and 200 or coalesce(source->>'mime','') not in ('application/pdf','image/png','image/jpeg') or (source->>'size')::integer not between 1 and 10485760 or coalesce(source->>'method','') not in ('PDF text','OCR','Mixed','Manual review') then raise exception 'Attach the original supplier COA for this delivery';end if;
 for param in select value from jsonb_array_elements(p_data->'parameters') loop
  if param ?| array['actual','result','conformity'] or coalesce(length(trim(param->>'name')),0) not between 1 and 300 or coalesce(length(trim(param->>'specification')),0) not between 1 and 2000 or length(coalesce(param->>'reference',''))>1000 or length(coalesce(param->>'method',''))>1000 or (param->>'min' is not null and jsonb_typeof(param->'min')<>'number') or (param->>'max' is not null and jsonb_typeof(param->'max')<>'number') or (param->>'min')::numeric>(param->>'max')::numeric then raise exception 'Every parameter needs its own name and specification; batch results cannot become defaults';end if;
  params:=params||jsonb_build_array(jsonb_build_object('id','p'||(23+idx),'row',23+idx,'name',trim(param->>'name'),'specification',trim(param->>'specification'),'reference',coalesce(nullif(trim(param->>'reference'),''),'Supplier COA'),'method',coalesce(nullif(trim(param->>'method'),''),'As per COA supplier'),'min',param->'min','max',param->'max'));idx:=idx+1;
 end loop;
 select * into base from public.rm_specifications where status='Template' and not(data ? 'coaSource') and data->'parameters'->0->>'row'='23' order by case when data->>'sourceSheet'='sod.bicarbonate solvay' then 0 else 1 end,id limit 1;
 if base.id is null then raise exception 'The standard G33-05 base form is unavailable';end if;
 perform pg_advisory_xact_lock(hashtext(receipt.material_id::text||receipt.supplier_id::text));
 hash:=encode(sha256(convert_to(jsonb_build_object('details',details,'parameters',params,'fileHash',source->>'fileHash')::text,'UTF8')),'hex');
 select * into saved from public.rm_specifications where material_id=receipt.material_id and supplier_id=receipt.supplier_id and data->>'contentHash'=hash;
 if saved.id is not null then return to_jsonb(saved)-'template_id';end if;
 select coalesce(max(revision),0)+1 into rev from public.rm_specifications where material_id=receipt.material_id and supplier_id=receipt.supplier_id;
 draft:=details||jsonb_build_object('parameters',params,'formNumber','QA-FO-G33-05','effectiveDate',base.data->>'effectiveDate','sourceFile',source->>'name','sourceSheet','Supplier COA','reviewNotes','[]'::jsonb,'preparedBy','','preparedPosition','','preparedDate','','exportBaseParameterCount',jsonb_array_length(base.data->'parameters'),'contentHash',hash,'coaSource',source||jsonb_build_object('reviewedBy',person,'reviewedAt',now()));
 insert into public.rm_specifications(material_id,supplier_id,revision,status,data,template_id) values(receipt.material_id,receipt.supplier_id,rev,'Template',draft,base.template_id) returning * into saved;
 perform private.rm_log(p_actor,'specification',saved.id::text,'Supplier COA template created','Extracted supplier COA reviewed by incoming operator',null,to_jsonb(saved)-'template_id');
 return to_jsonb(saved)-'template_id';
end $$;
revoke all on function public.rm_create_coa_template(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.rm_create_coa_template(uuid,uuid,jsonb) to service_role;
create or replace function public.rm_save_report(p_actor uuid,p_change jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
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
  if spec.id is null or (old_report.id is null and spec.status not in ('Template','Approved')) or (old_report.id is null and (spec.status<>'Template' or spec.material_id is not null) and (spec.material_id is distinct from receipt.material_id or spec.supplier_id is distinct from receipt.supplier_id)) then raise exception 'Select a supplied material report template';end if;
  if old_report.id is not null and old_report.specification_id<>spec.id then raise exception 'This report keeps its original specification revision';end if;
  -- Saved reports retain their original template and limits, independently of later library changes.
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
