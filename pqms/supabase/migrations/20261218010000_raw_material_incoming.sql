-- Raw material incoming register. Monthly mode is an explicit administrator choice.
create table public.rm_suppliers(
 id uuid primary key,code text not null unique check(length(trim(code)) between 1 and 80),name text not null check(length(trim(name)) between 1 and 200),
 contact text not null default '' check(length(contact)<=1000),approval text not null default 'Pending' check(approval in ('Pending','Approved','Rejected')),
 active boolean not null default true,version integer not null default 1 check(version>0)
);
create table public.rm_plant_mapping(code text primary key check(code in ('A','C','GMP','LD')),plant_id text references public.plants(id));
create unique index rm_suppliers_normalized_code_idx on public.rm_suppliers(lower(trim(code)));
insert into public.rm_plant_mapping(code,plant_id) values('A','A'),('C','C'),('GMP',null),('LD',null); -- Literal plant codes map directly; legacy codes require confirmation.
create table public.rm_materials(
 id uuid primary key,code text not null unique check(length(trim(code)) between 1 and 80),name text not null check(length(trim(name)) between 1 and 200),
 default_supplier_id uuid not null references public.rm_suppliers(id),default_plant text references public.rm_plant_mapping(code),
 uom text not null check(length(trim(uom)) between 1 and 30),kg_factor numeric check(kg_factor>0 and kg_factor<1e12),
 active boolean not null default true,version integer not null default 1 check(version>0)
);
create index rm_materials_supplier_idx on public.rm_materials(default_supplier_id);
create unique index rm_materials_normalized_code_idx on public.rm_materials(lower(trim(code)));
create index rm_materials_plant_idx on public.rm_materials(default_plant);
create table public.rm_material_suppliers(material_id uuid references public.rm_materials(id),supplier_id uuid references public.rm_suppliers(id),active boolean not null default true,primary key(material_id,supplier_id));
create index rm_material_suppliers_supplier_idx on public.rm_material_suppliers(supplier_id);
create table public.rm_number_config(id integer primary key check(id=1),mode text not null default 'continuous' check(mode in ('continuous','monthly')),prefix text not null default '',suffix text not null default '',width integer not null default 1 check(width between 1 and 15),next_number bigint check(next_number between 1 and 9007199254740991),configured boolean not null default false,version integer not null default 1);
insert into public.rm_number_config(id) values(1); -- Intentionally unconfigured.
create table public.rm_records(
 id uuid primary key,analysis_no text not null unique check(length(trim(analysis_no)) between 1 and 100),received_date date not null,
 material_id uuid not null references public.rm_materials(id),supplier_id uuid not null references public.rm_suppliers(id),
 business_plant text not null references public.rm_plant_mapping(code),plant_id text not null references public.plants(id),
 data jsonb not null,version integer not null default 1,lot_id text unique references public.inspection_lots(id),
 voided boolean not null default false,created_by uuid not null references public.profiles(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index rm_records_scope_date_idx on public.rm_records(plant_id,received_date desc,id);
create index rm_records_material_supplier_idx on public.rm_records(material_id,supplier_id);
create index rm_records_supplier_idx on public.rm_records(supplier_id);
create index rm_records_business_plant_idx on public.rm_records(business_plant);
create index rm_records_created_by_idx on public.rm_records(created_by);
create index rm_records_duplicate_idx on public.rm_records(plant_id,material_id,(data->>'lotNumber'),(data->>'deliveryOrder'));
create table public.rm_number_ledger(analysis_no text primary key,record_id uuid not null unique references public.rm_records(id) deferrable initially deferred,numeric_value bigint,created_at timestamptz not null default now());
create table public.rm_audit(id uuid primary key default gen_random_uuid(),entity_type text not null,entity_id text not null,action text not null,actor_id uuid not null references public.profiles(id),actor_name text not null,reason text not null,before_data jsonb,after_data jsonb,created_at timestamptz not null default now());
create index rm_audit_entity_idx on public.rm_audit(entity_type,entity_id,created_at desc);
create index rm_audit_actor_idx on public.rm_audit(actor_id);
create table public.rm_import_history(id uuid primary key default gen_random_uuid(),file_hash text not null,filename text not null,actor_id uuid not null references public.profiles(id),imported integer not null,duplicates integer not null,created_at timestamptz not null default now());
create index rm_import_actor_idx on public.rm_import_history(actor_id);
do $$ declare name text; begin foreach name in array array['rm_suppliers','rm_plant_mapping','rm_materials','rm_material_suppliers','rm_number_config','rm_records','rm_number_ledger','rm_audit','rm_import_history'] loop
 execute format('alter table public.%I enable row level security',name);execute format('revoke all on public.%I from public,anon,authenticated',name);
 execute format('grant select,insert,update on public.%I to service_role',name);
 end loop;end $$;
revoke update,delete on public.rm_audit,public.rm_number_ledger,public.rm_import_history from service_role;
create trigger rm_audit_immutable before update or delete on public.rm_audit for each row execute function private.immutable_audit();
create trigger rm_ledger_immutable before update or delete on public.rm_number_ledger for each row execute function private.immutable_audit();
create trigger rm_import_immutable before update or delete on public.rm_import_history for each row execute function private.immutable_audit();

create function private.rm_authorize(p_actor uuid,p_mode text,p_plant text default null) returns text language plpgsql stable set search_path=public,private,pg_temp as $$
declare person public.profiles; operation text; begin
 select * into person from public.profiles where id=p_actor and active;
 if person.id is null or person.role_id not in ('Administrator','QA Manager','QA Inspector','Warehouse','Laboratory','Plant Manager') then raise exception 'Incoming QA access is required';end if;
 if p_mode in ('create','edit','inspection','import','void') and person.role_id not in ('Administrator','QA Manager','QA Inspector') then raise exception 'Authorized QA sign-off is required';end if;
 if p_mode='master' and person.role_id not in ('Administrator','QA Manager') then raise exception 'QA administrator access is required';end if;
 if p_mode='setup' and person.role_id<>'Administrator' then raise exception 'Administrator setup access is required';end if;
 if not exists(select 1 from public.user_plant_access where user_id=p_actor and (p_plant is null or plant_id=p_plant)) then raise exception 'Plant is outside your access';end if;
 operation:=case when p_mode in ('create','inspection') then 'register' when p_mode in ('edit','void') then 'update-receipt' when p_mode='import' then 'import' when p_mode in ('master','setup') then 'settings' else null end;
 if exists(select 1 from public.user_permissions where user_id=p_actor and permission=operation and not allowed) then raise exception 'This operation is restricted for your account';end if;
 return person.display_name;
end $$;
create function private.rm_log(p_actor uuid,p_type text,p_id text,p_action text,p_reason text,p_before jsonb,p_after jsonb) returns void language sql set search_path=public,pg_temp as $$
 insert into public.rm_audit(entity_type,entity_id,action,actor_id,actor_name,reason,before_data,after_data) select p_type,p_id,p_action,p_actor,display_name,p_reason,p_before,p_after from public.profiles where id=p_actor;
$$;
create function private.rm_counter_value(p_number text,p_prefix text,p_suffix text) returns bigint language plpgsql immutable as $$
declare digits text;begin
 if left(p_number,length(p_prefix))<>p_prefix or (length(p_suffix)>0 and right(p_number,length(p_suffix))<>p_suffix) then return null;end if;
 digits:=substring(p_number from length(p_prefix)+1 for greatest(0,length(p_number)-length(p_prefix)-length(p_suffix)));
 if digits~'^[0-9]{1,15}$' then return digits::bigint;end if;return null;
end $$;
create function private.rm_resolve_prefix(p_prefix text,p_date date) returns text language sql immutable as $$
 select replace(replace(replace(p_prefix,'{YYYY}',to_char(p_date,'YYYY')),'{Y}',right(to_char(p_date,'YYYY'),1)),'{MM}',to_char(p_date,'MM'));
$$;
create function private.rm_pack_quantity(p_text text) returns jsonb language plpgsql immutable as $$
declare parts text[];count_value numeric;weight_value numeric;begin
 parts:=regexp_match(upper(replace(trim(p_text),',','')),'^(?:([0-9]+(?:[.][0-9]+)?)[[:space:]]*[X×][[:space:]]*)?([0-9]+(?:[.][0-9]+)?)[[:space:]]*(KG|GM|G)$');
 if parts is null then return null;end if;
 count_value:=coalesce(parts[1]::numeric,1);weight_value:=parts[2]::numeric*case parts[3] when 'KG' then 1 else 0.001 end;
 if count_value<=0 or weight_value<=0 or count_value>=1e15 or count_value*weight_value>=1e18 then return null;end if;
 return jsonb_build_object('quantity',case when parts[1] is null then weight_value else count_value end,'kg',count_value*weight_value);
end $$;
create function public.rm_configure(p_actor uuid,p_data jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare old_config public.rm_number_config;next_config public.rm_number_config;maximum bigint;next_value bigint;prefix_value text;suffix_value text;begin
 perform private.rm_authorize(p_actor,'setup');
 if not (p_data ?& array['prefix','suffix','width','next_number','version','gmp','ld','reason']) or jsonb_typeof(p_data->'next_number')<>'number' or jsonb_typeof(p_data->'width')<>'number' or jsonb_typeof(p_data->'version')<>'number' or coalesce(p_data->>'version','')!~'^[0-9]+$' or coalesce(length(trim(p_data->>'reason')),0) not between 5 and 2000 then raise exception 'Complete verified numbering and plant configuration is required';end if;
 if length(trim(p_data->>'reason')) not between 5 and 2000 then raise exception 'Configuration change reason is required';end if;
 select * into old_config from public.rm_number_config where id=1 for update;
 if old_config.version<>(p_data->>'version')::integer then raise exception 'Configuration changed. Refresh and retry';end if;
 prefix_value:=coalesce(p_data->>'prefix','');suffix_value:=coalesce(p_data->>'suffix','');next_value:=(p_data->>'next_number')::bigint;
 if length(prefix_value)>32 or length(suffix_value)>32 or (p_data->>'width')::integer not between 1 and 15 or next_value not between 1 and 9007199254740991 then raise exception 'Invalid numbering format';end if;
 select max(coalesce(numeric_value,private.rm_counter_value(analysis_no,prefix_value,suffix_value))) into maximum from public.rm_number_ledger;
 if coalesce(p_data->>'mode','continuous')='continuous' and (next_value<=coalesce(maximum,0) or (old_config.mode='continuous' and next_value<coalesce(old_config.next_number,1))) then raise exception 'Next number must exceed all reserved numbers and cannot move backwards';end if;
 if coalesce(p_data->>'mode','continuous') not in ('continuous','monthly') then raise exception 'Invalid numbering mode';end if;
 if p_data->>'mode'='monthly' and (position('{MM}' in prefix_value)=0 or (position('{Y}' in prefix_value)=0 and position('{YYYY}' in prefix_value)=0)) then raise exception 'Monthly prefix must include {Y} or {YYYY} and {MM}';end if;
 if coalesce(p_data->>'gmp','') not in ('','A','C') or coalesce(p_data->>'ld','') not in ('','A','C') then raise exception 'Invalid legacy plant mapping';end if;
 if nullif(p_data->>'gmp','') is not null then perform private.rm_authorize(p_actor,'setup',p_data->>'gmp');end if;if nullif(p_data->>'ld','') is not null then perform private.rm_authorize(p_actor,'setup',p_data->>'ld');end if;
 perform private.rm_log(p_actor,'plant-mapping','GMP-LD','Mapping configured',p_data->>'reason',(select jsonb_agg(to_jsonb(m)) from public.rm_plant_mapping m),jsonb_build_object('GMP',p_data->>'gmp','LD',p_data->>'ld'));
 update public.rm_plant_mapping set plant_id=case code when 'GMP' then nullif(p_data->>'gmp','') else nullif(p_data->>'ld','') end where code in ('GMP','LD');
 update public.rm_number_config set mode=coalesce(p_data->>'mode','continuous'),prefix=prefix_value,suffix=suffix_value,width=(p_data->>'width')::integer,next_number=next_value,configured=true,version=version+1 where id=1 returning * into next_config;
 perform private.rm_log(p_actor,'numbering','1','Numbering configured',p_data->>'reason',to_jsonb(old_config),to_jsonb(next_config));return to_jsonb(next_config);
end $$;

create function public.rm_write_master(p_actor uuid,p_kind text,p_data jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare entity_id uuid:=(p_data->>'id')::uuid;expected integer:=(p_data->>'version')::integer;old_value jsonb;next_value jsonb;sup_id uuid;begin
 perform private.rm_authorize(p_actor,'master');
 perform 1 from public.rm_number_config where id=1 for update;
 if not (p_data ?& array['id','version','code','name','active']) or coalesce(length(trim(p_data->>'code')),0) not between 1 and 80 or coalesce(length(trim(p_data->>'name')),0) not between 1 and 200 or jsonb_typeof(p_data->'active')<>'boolean' or jsonb_typeof(p_data->'code')<>'string' or jsonb_typeof(p_data->'name')<>'string' or coalesce(p_data->>'version','')!~'^[0-9]+$' then raise exception 'Valid code, name and active state are required';end if;
 if expected>0 and length(trim(p_data->>'reason')) not between 5 and 2000 then raise exception 'Reason for master change is required';end if;
 if p_kind='supplier' then
  select to_jsonb(s) into old_value from public.rm_suppliers s where id=entity_id for update;
  if coalesce((old_value->>'version')::integer,0)<>expected then raise exception 'Supplier changed. Refresh and retry';end if;
  if coalesce(p_data->>'approval','') not in ('Pending','Approved','Rejected') or length(coalesce(p_data->>'contact',''))>1000 then raise exception 'Invalid supplier approval or contact';end if;
  insert into public.rm_suppliers(id,code,name,contact,approval,active,version) values(entity_id,trim(p_data->>'code'),trim(p_data->>'name'),coalesce(p_data->>'contact',''),p_data->>'approval',(p_data->>'active')::boolean,expected+1)
  on conflict(id) do update set code=excluded.code,name=excluded.name,contact=excluded.contact,approval=excluded.approval,active=excluded.active,version=excluded.version returning to_jsonb(rm_suppliers.*) into next_value;
 elsif p_kind='material' then
  select to_jsonb(m)||jsonb_build_object('suppliers',(select coalesce(jsonb_agg(supplier_id),'[]'::jsonb) from public.rm_material_suppliers where material_id=m.id and active)) into old_value from public.rm_materials m where id=entity_id for update;
  if coalesce((old_value->>'version')::integer,0)<>expected then raise exception 'Material changed. Refresh and retry';end if;
  if coalesce(length(trim(p_data->>'uom')),0) not between 1 and 30 or coalesce(jsonb_typeof(p_data->'suppliers'),'')<>'array' or jsonb_array_length(p_data->'suppliers')<1 or not coalesce(p_data->'suppliers' ? (p_data->>'default_supplier_id'),false) then raise exception 'Unit and authorized/default suppliers are required';end if;
  insert into public.rm_materials(id,code,name,default_supplier_id,default_plant,uom,kg_factor,active,version) values(entity_id,trim(p_data->>'code'),trim(p_data->>'name'),(p_data->>'default_supplier_id')::uuid,nullif(p_data->>'default_plant',''),trim(p_data->>'uom'),(p_data->>'kg_factor')::numeric,(p_data->>'active')::boolean,expected+1)
  on conflict(id) do update set code=excluded.code,name=excluded.name,default_supplier_id=excluded.default_supplier_id,default_plant=excluded.default_plant,uom=excluded.uom,kg_factor=excluded.kg_factor,active=excluded.active,version=excluded.version returning to_jsonb(rm_materials.*) into next_value;
  update public.rm_material_suppliers set active=false where material_id=entity_id;
  for sup_id in select value::uuid from jsonb_array_elements_text(p_data->'suppliers') loop
   insert into public.rm_material_suppliers values(entity_id,sup_id,true) on conflict(material_id,supplier_id) do update set active=true;
  end loop;
  next_value:=next_value||jsonb_build_object('suppliers',p_data->'suppliers');
 else raise exception 'Invalid master type';end if;
 perform private.rm_log(p_actor,p_kind,entity_id::text,'Master saved',case when expected=0 then 'Master created' else p_data->>'reason' end,old_value,next_value);return next_value;
end $$;

create function public.rm_save_record(p_actor uuid,p_data jsonb,p_historical jsonb default null) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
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
   counter:=config.next_number;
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

create function public.rm_void_record(p_actor uuid,p_id uuid,p_version integer,p_reason text) returns void language plpgsql set search_path=public,private,pg_temp as $$
declare record public.rm_records;next_record public.rm_records;begin select * into record from public.rm_records where id=p_id for update;perform private.rm_authorize(p_actor,'void',record.plant_id);
 if record.id is null or p_version is null or record.version<>p_version or record.voided then raise exception 'Record changed or unavailable';end if;
 if record.lot_id is not null then raise exception 'A linked QA inspection must be handled through the existing disposition workflow';end if;
 if length(trim(p_reason)) not between 5 and 2000 then raise exception 'Reason for void is required';end if;
 update public.rm_records set voided=true,version=version+1,updated_at=now() where id=p_id returning * into next_record;
 perform private.rm_log(p_actor,'record',p_id::text,'Record voided',p_reason,to_jsonb(record),to_jsonb(next_record));
end $$;

create view public.rm_register_view with(security_invoker=true) as select r.*,
 case when r.voided then 'Voided' when l.status='Approved' then 'Approved' when l.status='Rejected' then 'Rejected' when l.status='Quarantined' or r.data->>'coa'='Not acceptable' then 'On hold' when l.status in ('Pending testing','Testing in progress','Awaiting review','Re-sampling') then 'Under testing' else 'Pending inspection' end as status,
 coalesce((select case d->>'result' when 'Verified' then 'Verified' when 'Failed' then 'Not acceptable' else 'Pending verification' end from jsonb_array_elements(l.payload->'documents') d where d->>'name'='COA / COC' limit 1),r.data->>'coa') as coa,
 coalesce((l.payload->>'coa')::boolean,(r.data->>'coaPresent')::boolean,false) as coa_document_present
 from public.rm_records r left join public.inspection_lots l on l.id=r.lot_id;
revoke all on public.rm_register_view from public,anon,authenticated;grant select on public.rm_register_view to service_role;

create function public.rm_read_register(p_actor uuid,p_filter jsonb) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
declare result jsonb;begin perform private.rm_authorize(p_actor,'read');
 with scoped as(select r.* from public.rm_register_view r where exists(select 1 from public.user_plant_access g where g.user_id=p_actor and g.plant_id=r.plant_id)
 and (coalesce(p_filter->>'plant','')='' or r.business_plant=p_filter->>'plant') and (coalesce(p_filter->>'from','')='' or r.received_date>=(p_filter->>'from')::date)
 and (coalesce(p_filter->>'to','')='' or r.received_date<=(p_filter->>'to')::date) and (coalesce(p_filter->>'status','')='' or r.status=p_filter->>'status')
 and (coalesce(p_filter->>'search','')='' or concat_ws(' ',r.analysis_no,r.data->'material'->>'name',r.data->>'lotNumber',r.data->'supplier'->>'name',r.data->>'deliveryOrder') ilike '%'||(p_filter->>'search')||'%')),
 paged as(select * from scoped order by received_date desc,created_at desc,id limit least(1000,greatest(1,coalesce((p_filter->>'size')::integer,50))) offset greatest(0,coalesce((p_filter->>'page')::integer,1)-1)*least(1000,greatest(1,coalesce((p_filter->>'size')::integer,50))))
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(p)) from paged p),'[]'::jsonb),'count',(select count(*) from scoped),'revision',(select count(*) from public.rm_audit),'stats',jsonb_build_object(
 'today',(select count(*) from scoped where received_date=(now() at time zone 'Asia/Kuala_Lumpur')::date and not voided),
 'pending',(select count(*) from scoped where status='Pending inspection'),'approved',(select count(*) from scoped where status='Approved'),
 'rejected',(select count(*) from scoped where status='Rejected'),'hold',(select count(*) from scoped where status='On hold'),
 'expiry',(select count(*) from scoped where not voided and nullif(data->>'expiry','')::date between (now() at time zone 'Asia/Kuala_Lumpur')::date and (now() at time zone 'Asia/Kuala_Lumpur')::date+30),
 'missingCoa',(select count(*) from scoped where not voided and not coa_document_present))) into result;return result;
end $$;

create function public.rm_bootstrap(p_actor uuid) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
begin perform private.rm_authorize(p_actor,'read');return jsonb_build_object('suppliers',coalesce((select jsonb_agg(to_jsonb(s) order by name) from public.rm_suppliers s),'[]'::jsonb),
 'materials',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('suppliers',(select coalesce(jsonb_agg(supplier_id),'[]'::jsonb) from public.rm_material_suppliers where material_id=m.id and active)) order by name) from public.rm_materials m),'[]'::jsonb),
 'mapping',(select jsonb_agg(to_jsonb(m)) from public.rm_plant_mapping m),'numbering',(select to_jsonb(c)-'id' from public.rm_number_config c where id=1));end $$;

create function public.rm_link_inspection(p_actor uuid,p_id uuid,p_record_version integer,p_expected_version integer,p_state jsonb,p_lot_id text) returns void language plpgsql set search_path=public,private,pg_temp as $$
declare record public.rm_records;next_record public.rm_records;lot jsonb;begin
 select * into record from public.rm_records where id=p_id for update;perform private.rm_authorize(p_actor,'inspection',record.plant_id);
 if record.id is null or p_record_version is null or p_expected_version is null or record.version<>p_record_version or record.voided or record.lot_id is not null then raise exception 'Register entry changed or already linked';end if;
 select item into lot from jsonb_array_elements(p_state->'lots') item where item->>'id'=p_lot_id;
 if lot is null or lot->>'rawRegisterId'<>p_id::text or lot->>'analysisNumber'<>record.analysis_no or lot->>'code'<>record.data->'material'->>'code' or lot->>'supplier'<>record.data->'supplier'->>'name' or lot->>'batch'<>record.data->>'lotNumber' or (lot->>'quantity')::numeric<>(record.data->>'quantity')::numeric or lot->>'status'<>'Document verification' or lot->>'plant'<>(case record.plant_id when 'A' then 'Plant A' else 'Plant C' end) then raise exception 'Inspection must match the registered delivery';end if;
 perform public.pqms_commit(p_expected_version,p_state,p_actor);
 update public.rm_records set lot_id=p_lot_id,version=version+1,updated_at=now() where id=p_id returning * into next_record;
 perform private.rm_log(p_actor,'record',p_id::text,'Incoming QA inspection linked','Inspection created through existing QA workflow',to_jsonb(record),to_jsonb(next_record));
end $$;
create function public.rm_import_records(p_actor uuid,p_rows jsonb,p_hash text,p_name text) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare item jsonb;imported integer:=0;duplicates integer:=0;begin
 perform private.rm_authorize(p_actor,'import');
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 200 or p_hash!~'^[a-f0-9]{64}$' or length(p_name) not between 1 and 200 then raise exception 'Invalid import batch';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  if exists(select 1 from public.rm_number_ledger where analysis_no=trim(item->'historical'->>'analysisNo')) then duplicates:=duplicates+1;continue;end if;
  perform public.rm_save_record(p_actor,item->'draft',item->'historical'||jsonb_build_object('source',p_name));imported:=imported+1;
 end loop;
 insert into public.rm_import_history(file_hash,filename,actor_id,imported,duplicates) values(p_hash,p_name,p_actor,imported,duplicates);
 return jsonb_build_object('imported',imported,'duplicates',duplicates);
end $$;
create function public.rm_import_masters(p_actor uuid,p_rows jsonb,p_hash text,p_name text) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare item jsonb;imported integer:=0;begin
 perform private.rm_authorize(p_actor,'master');
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 200 or p_hash!~'^[a-f0-9]{64}$' then raise exception 'Invalid master import';end if;
 for item in select value from jsonb_array_elements(p_rows) loop perform public.rm_write_master(p_actor,item->>'kind',item->'data');imported:=imported+1;end loop;
 insert into public.rm_import_history(file_hash,filename,actor_id,imported,duplicates) values(p_hash,p_name,p_actor,imported,0);return jsonb_build_object('imported',imported);
end $$;
create function public.rm_reserved_numbers(p_actor uuid,p_numbers jsonb) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
begin perform private.rm_authorize(p_actor,'import');if jsonb_typeof(p_numbers)<>'array' or jsonb_array_length(p_numbers)>200 then raise exception 'Check up to 200 historical numbers at a time';end if;
 return jsonb_build_object('duplicates',coalesce((select jsonb_agg(analysis_no) from public.rm_number_ledger where analysis_no in (select trim(value) from jsonb_array_elements_text(p_numbers))),'[]'::jsonb));end $$;
-- Every public function is service-only; authenticated identity is supplied only by the verified Edge gateway.
do $$ declare f record;begin for f in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and proname like 'rm_%' loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);execute format('grant execute on function %s to service_role',f.signature);end loop;end $$;
grant usage on schema private to service_role;
revoke all on function private.rm_authorize(uuid,text,text),private.rm_log(uuid,text,text,text,text,jsonb,jsonb),private.rm_counter_value(text,text,text),private.rm_resolve_prefix(text,date),private.rm_pack_quantity(text) from public,anon,authenticated;
grant execute on function private.rm_authorize(uuid,text,text),private.rm_log(uuid,text,text,text,text,jsonb,jsonb),private.rm_counter_value(text,text,text),private.rm_resolve_prefix(text,date),private.rm_pack_quantity(text) to service_role;
