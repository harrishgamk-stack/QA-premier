insert into public.roles(id) values('Certificate of Analysis') on conflict do nothing;
create table public.coa_products (
 id uuid primary key default gen_random_uuid(),description text not null,description_key text not null unique,
 details jsonb not null,parameters jsonb not null,version integer not null default 1,
 created_by uuid not null references public.profiles(id),updated_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.coa_certificates (
 id uuid primary key default gen_random_uuid(),certificate_number bigserial unique not null,product_id uuid not null references public.coa_products(id),
 description text not null,product_details jsonb not null,batch_details jsonb not null,parameters jsonb not null,version integer not null default 1,
 created_by uuid not null references public.profiles(id),updated_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.coa_audit (
 id uuid primary key default gen_random_uuid(),certificate_id uuid not null references public.coa_certificates(id),actor_id uuid not null references public.profiles(id),
 actor_name text not null,reason text not null,before_certificate jsonb,after_certificate jsonb not null,product_before jsonb,product_after jsonb not null,
 created_at timestamptz not null default now()
);
create index coa_certificates_updated_idx on public.coa_certificates(updated_at desc);
create index coa_certificates_product_idx on public.coa_certificates(product_id);
create index coa_audit_certificate_idx on public.coa_audit(certificate_id,created_at desc);
alter table public.coa_products enable row level security;
alter table public.coa_certificates enable row level security;
alter table public.coa_audit enable row level security;
revoke all on public.coa_products,public.coa_certificates,public.coa_audit from public,anon,authenticated;
grant select,insert,update on public.coa_products,public.coa_certificates to service_role;
grant select,insert on public.coa_audit to service_role;
grant usage,select on sequence public.coa_certificates_certificate_number_seq to service_role;
create trigger coa_audit_append_only before update or delete on public.coa_audit for each row execute function private.immutable_audit();
create function private.can_use_coa(p_user uuid) returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_user and p.active and (p.role_id in ('Administrator','Certificate of Analysis') or exists(select 1 from public.user_permissions u where u.user_id=p_user and u.permission='coa' and u.allowed)));
$$;
revoke all on function private.can_use_coa(uuid) from public,anon,authenticated;
grant execute on function private.can_use_coa(uuid) to service_role;
create function public.coa_write_certificate(p_actor uuid,p_id uuid,p_data jsonb) returns public.coa_certificates
language plpgsql security invoker set search_path=public,pg_temp as $$
declare product public.coa_products; previous_product public.coa_products; old_row public.coa_certificates; saved public.coa_certificates;
 description_value text:=trim(p_data->>'description'); key_value text; definitions jsonb; field_key text; param jsonb; actor_name text; detail_value jsonb:=p_data->'productDetails'; batch_value jsonb:=p_data->'batchDetails';
begin
 if not private.can_use_coa(p_actor) then raise exception 'Certificate of Analysis access is required'; end if;
 if coalesce(length(description_value),0) not between 1 and 110 or jsonb_typeof(detail_value) is distinct from 'object' or jsonb_typeof(batch_value) is distinct from 'object' or jsonb_typeof(p_data->'parameters') is distinct from 'array' then raise exception 'Invalid certificate data'; end if;
 if jsonb_array_length(p_data->'parameters') not between 1 and 15 then raise exception 'Use 1-15 parameters'; end if;
 foreach field_key in array array['skuNumber','packSize','shelfLife','market'] loop if coalesce(length(trim(detail_value->>field_key)),0) not between 1 and 26 then raise exception 'Product detail required: %',field_key; end if; end loop;
 foreach field_key in array array['manufacturingDate','expiryDate','batchNo','lotNo','line','shift','dateIssued','status'] loop if coalesce(length(trim(batch_value->>field_key)),0) not between 1 and 36 then raise exception 'Batch detail required: %',field_key; end if; end loop;
 if (batch_value->>'manufacturingDate')!~'^\d{4}-\d{2}-\d{2}$' or (batch_value->>'expiryDate')!~'^\d{4}-\d{2}-\d{2}$' or (batch_value->>'dateIssued')!~'^\d{4}-\d{2}-\d{2}$' or (batch_value->>'expiryDate')::date < (batch_value->>'manufacturingDate')::date or (batch_value->>'status') not in ('PASS','FAIL','HOLD') then raise exception 'Invalid batch dates or status'; end if;
 for param in select value from jsonb_array_elements(p_data->'parameters') loop
  if coalesce(length(trim(param->>'name')),0) not between 1 and 140 or coalesce(length(trim(param->>'specification')),0) not between 1 and 240 or coalesce(length(trim(param->>'result')),0) not between 1 and 65 then raise exception 'Each parameter requires a name, specification and result'; end if;
 end loop;
 if (select count(distinct upper(trim(value->>'name'))) from jsonb_array_elements(p_data->'parameters'))<>jsonb_array_length(p_data->'parameters') then raise exception 'Parameter names must be unique'; end if;
 key_value:=upper(regexp_replace(normalize(description_value,NFKC),'\s+',' ','g'));
 perform pg_advisory_xact_lock(hashtextextended('coa:'||key_value,0));
 select * into old_row from public.coa_certificates where id=p_id for update;
 if old_row.id is not null and old_row.version is distinct from (p_data->>'expectedVersion')::integer then raise exception 'Certificate changed; refresh and retry' using errcode='40001'; end if;
 if old_row.id is null and coalesce((p_data->>'expectedVersion')::integer,0)<>0 then raise exception 'Certificate is unavailable' using errcode='40001'; end if;
 if old_row.id is not null and coalesce(length(trim(p_data->>'reason')),0)<5 then raise exception 'A reason is required for certificate edits'; end if;
 select jsonb_agg(jsonb_build_object('name',value->>'name','specification',value->>'specification')) into definitions from jsonb_array_elements(p_data->'parameters');
 select * into product from public.coa_products where description_key=key_value for update;
 previous_product:=product;
 if product.id is not null and nullif(p_data->>'productId','') is not null and product.id<>(p_data->>'productId')::uuid then raise exception 'Product changed; select the matching item description again'; end if;
 if product.id is null then
  if nullif(p_data->>'productId','') is not null then raise exception 'Item description changed; select or register this product again'; end if;
  insert into public.coa_products(description,description_key,details,parameters,created_by,updated_by) values(description_value,key_value,detail_value,definitions,p_actor,p_actor) returning * into product;
 elsif coalesce((p_data->>'updateProductDefaults')::boolean,false) then
  if product.version is distinct from (p_data->>'productVersion')::integer then raise exception 'Product defaults changed; refresh and retry' using errcode='40001'; end if;
  update public.coa_products set description=description_value,details=detail_value,parameters=definitions,version=version+1,updated_by=p_actor,updated_at=now() where id=product.id returning * into product;
 end if;
 if old_row.id is null then
  insert into public.coa_certificates(id,product_id,description,product_details,batch_details,parameters,created_by,updated_by) values(p_id,product.id,description_value,detail_value,batch_value,p_data->'parameters',p_actor,p_actor) returning * into saved;
 else
  update public.coa_certificates set product_id=product.id,description=description_value,product_details=detail_value,batch_details=batch_value,parameters=p_data->'parameters',version=version+1,updated_by=p_actor,updated_at=now() where id=p_id returning * into saved;
 end if;
 select display_name into actor_name from public.profiles where id=p_actor;
 insert into public.coa_audit(certificate_id,actor_id,actor_name,reason,before_certificate,after_certificate,product_before,product_after) values(saved.id,p_actor,actor_name,case when old_row.id is null then 'Certificate created' else trim(p_data->>'reason') end,case when old_row.id is null then null else to_jsonb(old_row) end,to_jsonb(saved),case when previous_product.id is null then null else to_jsonb(previous_product) end,to_jsonb(product));
 return saved;
end $$;
revoke all on function public.coa_write_certificate(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.coa_write_certificate(uuid,uuid,jsonb) to service_role;

create or replace function public.pqms_update_user_access(p_actor uuid,p_change jsonb) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
declare caller public.profiles; target public.profiles; staff public.fg_staff;
  target_id uuid:=(p_change->>'id')::uuid; new_role text:=p_change->>'role';
  new_active boolean:=(p_change->>'active')::boolean;
  new_manager boolean:=(p_change->>'canManageUsers')::boolean;
  plant_ids text[]; denied text[]; fg_sections text[]; before_value jsonb;
  known text[]:=array['register','import','update-receipt','verify','attachment','assign','start','save-results','submit','verify-exception','disposition','resample','issue-stickers','print-stickers','print-sticker','void-sticker','apply-stickers','sap-release','warehouse-release','create-spec','update-spec','revise-spec','submit-spec','approve-spec','add-aql','create-ncr','update-ncr','settings'];
begin
  perform pg_advisory_xact_lock(76161216);
  select * into caller from public.profiles where id=p_actor;
  if caller.id is null or not caller.active or not(caller.role_id='Administrator' or caller.can_manage_users) then raise exception 'User Access permission is required'; end if;
  if target_id=p_actor then raise exception 'Another access administrator must change your own permissions'; end if;
  select * into target from public.profiles where id=target_id for update;
  if target.id is null then raise exception 'Account not found'; end if;
  if (p_change->>'version')::integer is distinct from target.access_version then raise exception 'User access changed; refresh and retry' using errcode='40001'; end if;
  if new_active is null or new_manager is null or not exists(select 1 from public.roles where id=new_role) then raise exception 'Invalid role or account status'; end if;
  if caller.role_id<>'Administrator' and (target.role_id='Administrator' or new_role='Administrator' or new_manager<>target.can_manage_users) then raise exception 'Only an Administrator can change administrators or delegate User Access'; end if;
  if length(trim(coalesce(p_change->>'reason','')))<5 or length(p_change->>'reason')>500 then raise exception 'A reason of 5-500 characters is required'; end if;
  select coalesce(array_agg(value),array[]::text[]) into plant_ids from jsonb_array_elements_text(p_change->'plants');
  select coalesce(array_agg(value),array[]::text[]) into denied from jsonb_array_elements_text(p_change->'deniedCommands');
  if not(plant_ids <@ array['A','C']::text[]) or cardinality(plant_ids)<>(select count(distinct x) from unnest(plant_ids) x) or not(denied <@ known) or cardinality(denied)<>(select count(distinct x) from unnest(denied) x) then raise exception 'Invalid permissions'; end if;
  if (new_role in ('Finished Goods','Certificate of Analysis') and cardinality(plant_ids)>0) or (new_role not in ('Finished Goods','Certificate of Analysis') and cardinality(plant_ids)=0) then raise exception 'Plant access must match the chosen role'; end if;
  select * into staff from public.fg_staff where user_id=target_id for update;
  if staff.staff_id is null and new_role='Finished Goods' then raise exception 'A Finished Goods department profile is required'; end if;
  if (staff.staff_id is null)<>(p_change->'finishedGoods'='null'::jsonb) then raise exception 'Finished Goods membership must match the department profile'; end if;
  if staff.staff_id is not null then
    select coalesce(array_agg(value),array[]::text[]) into fg_sections from jsonb_array_elements_text(p_change->'finishedGoods'->'sections');
    if not(fg_sections <@ array['intake','checks','release','warehouse']::text[]) or cardinality(fg_sections)<>(select count(distinct x) from unnest(fg_sections) x) or (p_change->'finishedGoods'->>'department') not in ('QA','Warehouse') then raise exception 'Invalid Finished Goods sections'; end if;
  end if;
  before_value:=jsonb_build_object('profile',to_jsonb(target),'finishedGoods',case when staff.staff_id is null then null else to_jsonb(staff) end,'plants',coalesce((select jsonb_agg(plant_id) from public.user_plant_access where user_id=target_id),'[]'::jsonb),'permissions',coalesce((select jsonb_agg(jsonb_build_object('permission',permission,'allowed',allowed)) from public.user_permissions where user_id=target_id),'[]'::jsonb));
  update public.profiles set role_id=new_role,active=new_active,can_manage_users=new_manager,access_version=access_version+1 where id=target_id;
  delete from public.user_plant_access where user_id=target_id;
  insert into public.user_plant_access(user_id,plant_id) select target_id,unnest(plant_ids);
  delete from public.user_permissions where user_id=target_id and permission=any(known);
  insert into public.user_permissions(user_id,permission,allowed) select target_id,unnest(denied),false;
  if staff.staff_id is not null then update public.fg_staff set department=p_change->'finishedGoods'->>'department',sections=fg_sections where user_id=target_id; end if;
  if p_change ? 'certificateOfAnalysis' then insert into public.user_permissions(user_id,permission,allowed) values(target_id,'coa',coalesce((p_change->>'certificateOfAnalysis')::boolean,false)) on conflict(user_id,permission) do update set allowed=excluded.allowed; end if;
  insert into public.user_access_audit(actor_id,target_id,reason,before_access,after_access) values(p_actor,target_id,trim(p_change->>'reason'),before_value,p_change-'reason');
end $$;
revoke all on function public.pqms_update_user_access(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.pqms_update_user_access(uuid,jsonb) to service_role;
