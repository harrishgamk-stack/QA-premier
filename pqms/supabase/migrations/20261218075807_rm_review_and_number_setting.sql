-- Preserve monthly numbering while allowing explicitly delegated QA operators to set the next unused number.
alter table public.rm_number_config add column monthly_starts jsonb not null default '{}'::jsonb check(jsonb_typeof(monthly_starts)='object');
create function private.rm_can_set_number(p_actor uuid) returns boolean language sql stable set search_path=public,private,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_actor and p.active and (p.role_id='Administrator' or (p.role_id in ('QA Inspector','QA Manager') and exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='rm-set-number' and u.allowed))) and not exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='register' and not u.allowed));
$$;
create function public.rm_number_state(p_actor uuid,p_date date) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
declare config public.rm_number_config;prefix_value text;counter bigint;begin
 perform private.rm_authorize(p_actor,'read');
 if p_date is null or p_date not between date '2000-01-01' and date '2199-12-31' then raise exception 'Valid received date required';end if;
 select * into config from public.rm_number_config where id=1;
 if not config.configured then raise exception 'Administrator must configure numbering first';end if;
 prefix_value:=case when config.mode='monthly' then private.rm_resolve_prefix(config.prefix,p_date) else config.prefix end;
 counter:=case when config.mode='monthly' then coalesce((config.monthly_starts->>to_char(p_date,'YYYY-MM'))::bigint,config.next_number) else config.next_number end;
 select greatest(counter,coalesce(max(private.rm_counter_value(analysis_no,prefix_value,config.suffix)),0)+1) into counter from public.rm_number_ledger;
 return jsonb_build_object('nextAnalysis',prefix_value||repeat('0',greatest(config.width-length(counter::text),0))||counter::text||config.suffix,'version',config.version,'date',p_date,'canSetNumber',private.rm_can_set_number(p_actor));
end $$;
create function public.rm_set_next_number(p_actor uuid,p_date date,p_number text,p_version integer,p_reason text) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare config public.rm_number_config;before_value jsonb;prefix_value text;counter bigint;maximum bigint;begin
 perform private.rm_authorize(p_actor,'create');
 if not private.rm_can_set_number(p_actor) then raise exception 'Set analysis number access is required';end if;
 if p_date is null or p_date not between date '2000-01-01' and date '2199-12-31' or coalesce(length(trim(p_reason)),0) not between 5 and 2000 then raise exception 'Received date and reason are required';end if;
 select * into config from public.rm_number_config where id=1 for update;
 if not config.configured or p_version is distinct from config.version then raise exception 'Number configuration changed. Refresh and retry';end if;
 before_value:=to_jsonb(config);
 prefix_value:=case when config.mode='monthly' then private.rm_resolve_prefix(config.prefix,p_date) else config.prefix end;
 counter:=private.rm_counter_value(p_number,prefix_value,config.suffix);
 if counter is null or counter not between 1 and 9007199254740991 or p_number is distinct from prefix_value||repeat('0',greatest(config.width-length(counter::text),0))||counter::text||config.suffix then raise exception 'Enter a complete analysis number in the configured format for this month';end if;
 select max(private.rm_counter_value(analysis_no,prefix_value,config.suffix)) into maximum from public.rm_number_ledger;
 if counter<=coalesce(maximum,0) or exists(select 1 from public.rm_number_ledger where analysis_no=p_number) then raise exception 'That number or a later number is already reserved. Choose the next unused number';end if;
 if config.mode='continuous' and counter<config.next_number then raise exception 'Continuous numbering cannot move backwards';end if;
 if config.mode='monthly' then update public.rm_number_config set monthly_starts=jsonb_set(monthly_starts,array[to_char(p_date,'YYYY-MM')],to_jsonb(counter)),version=version+1 where id=1;
 else update public.rm_number_config set next_number=counter,version=version+1 where id=1;end if;
 perform private.rm_log(p_actor,'numbering','1','Next analysis number set',trim(p_reason),before_value,(select to_jsonb(c)||jsonb_build_object('selectedDate',p_date,'nextAnalysis',p_number) from public.rm_number_config c where id=1));
 return public.rm_number_state(p_actor,p_date);
end $$;
revoke all on function private.rm_can_set_number(uuid),public.rm_number_state(uuid,date),public.rm_set_next_number(uuid,date,text,integer,text) from public,anon,authenticated;
grant execute on function private.rm_can_set_number(uuid),public.rm_number_state(uuid,date),public.rm_set_next_number(uuid,date,text,integer,text) to service_role;

create or replace function public.rm_save_record(p_actor uuid,p_data jsonb,p_historical jsonb default null) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare record_id uuid:=(p_data->>'id')::uuid;old_row public.rm_records;next_row public.rm_records;material public.rm_materials;supplier public.rm_suppliers;config public.rm_number_config;plant_value text;actor_name text;number_value text;counter bigint;kg numeric;factor numeric;payload jsonb;date_value date;expiry_value date;duplicate_exists boolean;resolved_prefix text;pack jsonb;quantity_text text;begin
 if not (p_data ?& array['id','version','date','materialId','supplierId','plant','deliveryOrder','quantity','qtyKg','lotNumber','coa','coaPresent','coaReason','remarks','sta','expiry','duplicateReason','reason']) or jsonb_typeof(p_data->'quantity') not in ('number','null') or jsonb_typeof(p_data->'version')<>'number' or coalesce(p_data->>'version','')!~'^[0-9]+$' or coalesce(p_data->>'date','')='' or coalesce(p_data->>'materialId','')='' or coalesce(p_data->>'supplierId','')='' then raise exception 'Incomplete incoming record';end if;
 -- Lock the counter before delivery checks so simultaneous duplicate submissions cannot evade acknowledgement.
 select * into config from public.rm_number_config where id=1 for update;
 select * into old_row from public.rm_records where id=record_id for update;
 if p_historical is not null and old_row.id is not null then raise exception 'Historical import cannot modify an existing record';end if;
 actor_name:=private.rm_authorize(p_actor,case when p_historical is not null then 'import' when old_row.id is null then 'create' else 'edit' end);
 if old_row.id is not null and old_row.version<>(p_data->>'version')::integer then raise exception 'Record changed. Refresh and retry';end if;
 if old_row.id is null and (p_data->>'version')::integer<>0 then raise exception 'Record not found';end if;
 if old_row.voided then raise exception 'Voided records cannot be changed';end if;
 if old_row.id is not null and length(trim(p_data->>'reason')) not between 5 and 2000 then raise exception 'Reason for correction is required';end if;
 select * into material from public.rm_materials where id=(p_data->>'materialId')::uuid for share;
 select * into supplier from public.rm_suppliers where id=(p_data->>'supplierId')::uuid for share;
 if p_historical is null and (old_row.id is null or old_row.material_id<>material.id or old_row.supplier_id<>supplier.id) and (not material.active or not supplier.active or supplier.approval<>'Approved' or not exists(select 1 from public.rm_material_suppliers where material_id=material.id and supplier_id=supplier.id and active)) then raise exception 'Choose an active material and authorized approved supplier';end if;
 if material.id is null or supplier.id is null then raise exception 'Material and supplier are required';end if;
 select plant_id into plant_value from public.rm_plant_mapping where code=p_data->>'plant';
 if old_row.business_plant=p_data->>'plant' then plant_value:=old_row.plant_id;end if;
 if plant_value is null then raise exception 'Configure the business plant mapping before entry';end if;
 perform private.rm_authorize(p_actor,case when old_row.id is null then 'create' else 'edit' end,plant_value);
 if old_row.id is not null then perform private.rm_authorize(p_actor,'edit',old_row.plant_id);end if;
 date_value:=(p_data->>'date')::date;expiry_value:=nullif(p_data->>'expiry','')::date;
 if date_value not between '2000-01-01'::date and '2199-12-31'::date or expiry_value<'2000-01-01'::date or expiry_value>'2199-12-31'::date then raise exception 'Invalid received or expiry date';end if;
 if (p_data->>'quantity')::numeric<=0 or (p_data->>'quantity')::numeric>=1e15 then raise exception 'Quantity must be positive and finite';end if;
 if p_data->>'quantity' is null and p_historical is null and not coalesce(old_row.data?'historical' and old_row.data->>'quantity' is null,false) then raise exception 'Incomplete incoming record: Quantity is required';end if;
 factor:=case when old_row.material_id=material.id then (old_row.data->'material'->>'kg_factor')::numeric else material.kg_factor end;
 quantity_text:=trim(coalesce(p_data->>'quantityText',''));
 if length(quantity_text)>100 then raise exception 'Pack quantity is too long';end if;
 pack:=private.rm_pack_quantity(quantity_text);
 if quantity_text<>'' and pack is null then raise exception 'Use a mass expression such as 25 X 20KG';end if;
 if pack is not null and abs((pack->>'quantity')::numeric-(p_data->>'quantity')::numeric)>0.000001 then raise exception 'Quantity does not match the pack expression';end if;
 kg:=case when p_historical is not null or (old_row.data?'historical' and quantity_text=coalesce(old_row.data->>'quantityText','') and (p_data->>'quantity')::numeric=(old_row.data->>'quantity')::numeric) then (p_data->>'qtyKg')::numeric when pack is not null then (pack->>'kg')::numeric when factor is not null then (p_data->>'quantity')::numeric*factor else (p_data->>'qtyKg')::numeric end;
 if kg<=0 or kg>=1e18 then raise exception 'QTY/KG must be positive and finite';end if;
 if coalesce(length(trim(p_data->>'lotNumber')),0) not between 1 and 200 or length(coalesce(p_data->>'deliveryOrder',''))>200 or (coalesce(length(trim(p_data->>'deliveryOrder')),0)=0 and p_historical is null and not coalesce(old_row.data?'historical' and old_row.data->>'deliveryOrder'='',false)) or length(coalesce(p_data->>'remarks',''))>2000 or length(coalesce(p_data->>'sta',''))>100 then raise exception 'Valid lot, delivery order and field lengths are required';end if;
 if coalesce(p_data->>'coa','') not in ('Pending verification','Verified','Not acceptable') or jsonb_typeof(p_data->'coaPresent')<>'boolean' then raise exception 'Invalid COA verification state';end if;
 if p_data->>'coa'<>'Pending verification' and length(trim(p_data->>'coaReason')) not between 1 and 1000 then raise exception 'COA verification evidence/reference is required';end if;
 if p_data->>'coa'='Verified' and not (p_data->>'coaPresent')::boolean then raise exception 'COA must be present before verification';end if;
 if old_row.lot_id is not null and (p_data->>'materialId'<>old_row.material_id::text or p_data->>'supplierId'<>old_row.supplier_id::text or p_data->>'plant'<>old_row.business_plant or date_value<>old_row.received_date or p_data->>'quantity'<>old_row.data->>'quantity' or p_data->>'lotNumber'<>old_row.data->>'lotNumber' or p_data->>'deliveryOrder'<>old_row.data->>'deliveryOrder' or coalesce(p_data->>'expiry','')<>coalesce(old_row.data->>'expiry','') or p_data->>'coa'<>old_row.data->>'coa' or coalesce(p_data->>'quantityText','')<>coalesce(old_row.data->>'quantityText','') or kg is distinct from (old_row.data->>'qtyKg')::numeric) then raise exception 'Linked inspection details must be corrected through the existing Incoming QA workflow';end if;
 select exists(select 1 from public.rm_records where id<>record_id and not voided and plant_id=plant_value and material_id=material.id and (lower(data->>'lotNumber')=lower(trim(p_data->>'lotNumber')) or lower(data->>'deliveryOrder')=lower(trim(p_data->>'deliveryOrder')))) into duplicate_exists;
 if duplicate_exists and length(trim(p_data->>'duplicateReason')) not between 5 and 2000 then raise exception 'Potential repeated delivery or lot: enter a justification to continue';end if;
 resolved_prefix:=case when config.mode='monthly' then private.rm_resolve_prefix(config.prefix,date_value) else config.prefix end;
 if old_row.id is null then
  if p_historical is not null then
   number_value:=trim(p_historical->>'analysisNo');if length(number_value) not between 1 and 100 then raise exception 'Historical analysis number is required';end if;
   counter:=case when config.configured then private.rm_counter_value(number_value,resolved_prefix,config.suffix) else null end;
  else
   if not config.configured or config.next_number is null then raise exception 'Administrator must configure the verified next analysis number';end if;
   counter:=case when config.mode='monthly' then coalesce((config.monthly_starts->>to_char(date_value,'YYYY-MM'))::bigint,config.next_number) else config.next_number end;
   if config.mode='monthly' then select greatest(counter,coalesce(max(private.rm_counter_value(analysis_no,resolved_prefix,config.suffix)),0)+1) into counter from public.rm_number_ledger;end if;
   loop
    if counter>9007199254740991 then raise exception 'Analysis sequence exhausted';end if;
    number_value:=resolved_prefix||repeat('0',greatest(config.width-length(counter::text),0))||counter::text||config.suffix;
    exit when not exists(select 1 from public.rm_number_ledger where analysis_no=number_value);counter:=counter+1;
   end loop;
  end if;
 else number_value:=old_row.analysis_no;end if;
 payload:=jsonb_build_object('id',record_id,'version',coalesce(old_row.version,0)+1,'date',date_value,'materialId',material.id,'supplierId',supplier.id,'plant',p_data->>'plant','deliveryOrder',trim(p_data->>'deliveryOrder'),'quantity',(p_data->>'quantity')::numeric,'qtyKg',kg,'quantityText',quantity_text,'lotNumber',trim(p_data->>'lotNumber'),'coa',p_data->>'coa','coaPresent',(p_data->>'coaPresent')::boolean,'coaReason',coalesce(p_data->>'coaReason',''),'remarks',coalesce(p_data->>'remarks',''),'sta',coalesce(p_data->>'sta',''),'expiry',coalesce(p_data->>'expiry',''),'duplicateReason',coalesce(p_data->>'duplicateReason',''),'material',to_jsonb(material),'supplier',to_jsonb(supplier),'sign',coalesce(old_row.data->>'sign',actor_name),'signerId',coalesce(old_row.data->>'signerId',p_actor::text),'signedAt',coalesce(old_row.data->>'signedAt',now()::text));
 if p_historical is not null then payload:=payload||jsonb_build_object('historical',p_historical,'material',to_jsonb(material)||jsonb_build_object('kg_factor',null));elsif old_row.data?'historical' then payload:=payload||jsonb_build_object('historical',old_row.data->'historical');end if;
 if old_row.material_id=material.id then payload:=payload||jsonb_build_object('material',old_row.data->'material');end if;
 if old_row.supplier_id=supplier.id then payload:=payload||jsonb_build_object('supplier',old_row.data->'supplier');end if;
 insert into public.rm_records(id,analysis_no,received_date,material_id,supplier_id,business_plant,plant_id,data,version,created_by) values(record_id,number_value,date_value,material.id,supplier.id,p_data->>'plant',plant_value,payload,coalesce(old_row.version,0)+1,p_actor)
 on conflict(id) do update set received_date=excluded.received_date,material_id=excluded.material_id,supplier_id=excluded.supplier_id,business_plant=excluded.business_plant,plant_id=excluded.plant_id,data=excluded.data,version=excluded.version,updated_at=now() returning * into next_row;
 if old_row.id is null then
  insert into public.rm_number_ledger(analysis_no,record_id,numeric_value) values(number_value,record_id,case when p_historical is null then counter else null end);
  if counter is not null and config.mode='continuous' then update public.rm_number_config set next_number=greatest(coalesce(next_number,1),counter+1) where id=1;end if;
 end if;
 perform private.rm_log(p_actor,'record',record_id::text,case when old_row.id is null then case when p_historical is null then 'Record created' else 'Historical record imported' end else 'Record corrected' end,case when old_row.id is null then coalesce(nullif(trim(p_data->>'duplicateReason'),''),'New register entry') else p_data->>'reason' end,case when old_row.id is null then null else to_jsonb(old_row) end,to_jsonb(next_row));return to_jsonb(next_row);
end $$;


create or replace function public.rm_bootstrap(p_actor uuid) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
begin perform private.rm_authorize(p_actor,'read');return jsonb_build_object('canSetNumber',private.rm_can_set_number(p_actor),'suppliers',coalesce((select jsonb_agg(to_jsonb(s) order by name) from public.rm_suppliers s),'[]'::jsonb),
 'materials',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('suppliers',(select coalesce(jsonb_agg(supplier_id),'[]'::jsonb) from public.rm_material_suppliers where material_id=m.id and active)) order by name) from public.rm_materials m),'[]'::jsonb),
 'mapping',(select jsonb_agg(to_jsonb(m)) from public.rm_plant_mapping m),'numbering',(select to_jsonb(c)-'id' from public.rm_number_config c where id=1));end $$;

