-- Dedicated Incoming Materials role and explicitly delegated supplier approval. No account is reassigned by this migration.

insert into public.roles(id) values('Incoming Materials') on conflict do nothing;

create or replace function private.rm_authorize(p_actor uuid,p_mode text,p_plant text default null) returns text language plpgsql stable set search_path=public,private,pg_temp as $$
declare person public.profiles; operation text; begin
 select * into person from public.profiles where id=p_actor and active;
 if person.id is null or person.role_id not in ('Administrator','QA Manager','QA Inspector','Incoming Materials','Warehouse','Laboratory','Plant Manager') then raise exception 'Incoming QA access is required';end if;
 if p_mode in ('create','edit','inspection','import','void') and person.role_id not in ('Administrator','QA Manager','QA Inspector','Incoming Materials') then raise exception 'Authorized QA sign-off is required';end if;
 if p_mode='master' and person.role_id not in ('Administrator','QA Manager') then raise exception 'QA administrator access is required';end if;
 if p_mode='setup' and person.role_id<>'Administrator' then raise exception 'Administrator setup access is required';end if;
 if not exists(select 1 from public.user_plant_access where user_id=p_actor and (p_plant is null or plant_id=p_plant)) then raise exception 'Plant is outside your access';end if;
 operation:=case when p_mode in ('create','inspection') then 'register' when p_mode in ('edit','void') then 'update-receipt' when p_mode='import' then 'import' when p_mode in ('master','setup') then 'settings' else null end;
 if exists(select 1 from public.user_permissions where user_id=p_actor and permission=operation and not allowed) then raise exception 'This operation is restricted for your account';end if;
 return person.display_name;
end $$;

create or replace function private.rm_can_set_number(p_actor uuid) returns boolean language sql stable set search_path=public,private,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_actor and p.active and (p.role_id='Administrator' or (p.role_id in ('QA Inspector','QA Manager','Incoming Materials') and exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='rm-set-number' and u.allowed))) and not exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='register' and not u.allowed));
$$;

create or replace function private.rm_can_add_masters(p_actor uuid) returns boolean language sql stable set search_path=public,private,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_actor and p.active and (p.role_id in ('Administrator','QA Manager') or (p.role_id in ('QA Inspector','Incoming Materials') and exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='rm-add-masters' and u.allowed))) and exists(select 1 from public.user_plant_access a where a.user_id=p.id) and not exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='settings' and not u.allowed));
$$;

create function private.rm_can_approve_suppliers(p_actor uuid) returns boolean language sql stable set search_path=public,private,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_actor and p.active and (p.role_id in ('Administrator','QA Manager') or (p.role_id in ('QA Inspector','Incoming Materials') and exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='rm-approve-suppliers' and u.allowed))) and exists(select 1 from public.user_plant_access a where a.user_id=p.id) and not exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='settings' and not u.allowed));
$$;

create or replace function public.rm_write_master(p_actor uuid,p_kind text,p_data jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare entity_id uuid:=(p_data->>'id')::uuid;expected integer:=(p_data->>'version')::integer;old_value jsonb;next_value jsonb;sup_id uuid;begin
 if expected=0 and private.rm_can_add_masters(p_actor) then
  perform private.rm_authorize(p_actor,'read');
 else perform private.rm_authorize(p_actor,'master');end if;
 perform 1 from public.rm_number_config where id=1 for update;
 if (select role_id from public.profiles where id=p_actor) not in ('Administrator','QA Manager') then
  if expected is distinct from 0 then raise exception 'Delegated master access only allows adding new entries';end if;
  if p_kind='supplier' and (coalesce(p_data->>'approval','') not in ('Pending','Approved') or (p_data->>'approval'='Approved' and not private.rm_can_approve_suppliers(p_actor))) then raise exception 'New suppliers must start Pending unless supplier approval access is granted';end if;
  if (p_kind='supplier' and exists(select 1 from public.rm_suppliers where lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(p_data->>'name'),'[[:space:]]+',' ','g')))) or (p_kind='material' and exists(select 1 from public.rm_materials where lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(p_data->>'name'),'[[:space:]]+',' ','g')))) then raise exception 'This name is already listed. Choose the existing entry';end if;
 end if;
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

create function public.rm_approve_supplier(p_actor uuid,p_id uuid,p_version integer,p_reason text) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare old_supplier public.rm_suppliers;next_supplier public.rm_suppliers;begin
 perform private.rm_authorize(p_actor,'read');
 if not private.rm_can_approve_suppliers(p_actor) then raise exception 'Supplier approval access is required';end if;
 if coalesce(length(trim(p_reason)),0) not between 5 and 2000 then raise exception 'Approval reference / reason is required';end if;
 perform 1 from public.rm_number_config where id=1 for update;
 select * into old_supplier from public.rm_suppliers where id=p_id for update;
 if old_supplier.id is null or p_version is distinct from old_supplier.version then raise exception 'Supplier changed. Refresh and retry';end if;
 if not old_supplier.active or old_supplier.approval<>'Pending' then raise exception 'Only active pending suppliers can be approved here';end if;
 update public.rm_suppliers set approval='Approved',version=version+1 where id=p_id returning * into next_supplier;
 perform private.rm_log(p_actor,'supplier',p_id::text,'Supplier approved',trim(p_reason),to_jsonb(old_supplier),to_jsonb(next_supplier));return to_jsonb(next_supplier);
end $$;
revoke all on function private.rm_can_approve_suppliers(uuid),public.rm_approve_supplier(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function private.rm_can_approve_suppliers(uuid),public.rm_approve_supplier(uuid,uuid,integer,text) to service_role;

create or replace function public.rm_bootstrap(p_actor uuid) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
begin perform private.rm_authorize(p_actor,'read');return jsonb_build_object('canApproveSuppliers',private.rm_can_approve_suppliers(p_actor),'canAddMasters',private.rm_can_add_masters(p_actor),'canSetNumber',private.rm_can_set_number(p_actor),'suppliers',coalesce((select jsonb_agg(to_jsonb(s) order by name) from public.rm_suppliers s),'[]'::jsonb),
 'materials',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('suppliers',(select coalesce(jsonb_agg(supplier_id),'[]'::jsonb) from public.rm_material_suppliers where material_id=m.id and active)) order by name) from public.rm_materials m),'[]'::jsonb),
 'mapping',(select jsonb_agg(to_jsonb(m)) from public.rm_plant_mapping m),'numbering',(select to_jsonb(c)-'id' from public.rm_number_config c where id=1));end $$;

create or replace function private.can_access_plant(p_plant text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null and exists(select 1 from public.profiles p join public.user_plant_access g on g.user_id=p.id where p.id=auth.uid() and p.active and p.role_id<>'Incoming Materials' and g.plant_id=p_plant);
$$;

create or replace function private.can_use_coa(p_user uuid) returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_user and p.active and p.role_id<>'Incoming Materials' and (p.role_id in ('Administrator','Certificate of Analysis') or exists(select 1 from public.user_permissions u where u.user_id=p_user and u.permission='coa' and u.allowed)));
$$;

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
  if caller.id is null or not caller.active or caller.role_id='Incoming Materials' or not(caller.role_id='Administrator' or caller.can_manage_users) then raise exception 'User Access permission is required'; end if;
  if target_id=p_actor then raise exception 'Another access administrator must change your own permissions'; end if;
  select * into target from public.profiles where id=target_id for update;
  if target.id is null then raise exception 'Account not found'; end if;
  if (p_change->>'version')::integer is distinct from target.access_version then raise exception 'User access changed; refresh and retry' using errcode='40001'; end if;
  if new_role='Incoming Materials' and (new_manager or coalesce((p_change->>'certificateOfAnalysis')::boolean,false) or coalesce(p_change->'finishedGoods','null'::jsonb)<>'null'::jsonb) then raise exception 'Incoming Materials role cannot access other modules or manage users';end if;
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

create or replace function public.fg_write_row(p_id uuid,p_month text,p_cells jsonb,p_expected_version integer,p_actor uuid,p_reason text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare old_row public.fg_tracking_rows; next_row public.fg_tracking_rows; staff public.fg_staff;
  col integer; section text; next_sequence integer; is_importing boolean;
begin
  if current_user<>'service_role' then raise exception 'Service repository access required'; end if;
  select s.* into staff from public.fg_staff s join public.profiles p on p.id=s.user_id where s.user_id=p_actor and s.active and p.active and p.role_id<>'Incoming Materials';
  if not found then raise exception 'No active Finished Goods edit access'; end if;
  if p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or jsonb_typeof(p_cells)<>'array' or jsonb_array_length(p_cells)<>19 then raise exception 'Invalid tracking row'; end if;
  if length(btrim(coalesce(p_reason,'')))=0 or length(p_reason)>2000 then raise exception 'A change reason is required'; end if;
  select * into old_row from public.fg_tracking_rows where id=p_id for update;
  if found then
    if old_row.month<>p_month or old_row.version<>p_expected_version then raise exception 'This batch changed; refresh before retrying' using errcode='40001'; end if;
  elsif p_expected_version<>0 or not ('intake'=any(staff.sections)) then
    raise exception 'Only the intake section can create batches';
  end if;
  if (old_row.id is null or p_cells->0 is distinct from old_row.cells->0) and length(btrim(coalesce(p_cells->>0,'')))=0 then raise exception 'Batch No is required'; end if;
  if (old_row.id is null or p_cells->4 is distinct from old_row.cells->4) and length(btrim(coalesce(p_cells->>4,'')))=0 then raise exception 'Product is required'; end if;
  for col in 0..18 loop
    if (old_row.id is null and coalesce(p_cells->>col,'')<>'') or (old_row.id is not null and p_cells->col is distinct from old_row.cells->col) then
      section := case when col<=9 then 'intake' when col<=13 then 'checks' when col<=15 then 'release' else 'warehouse' end;
      if not (section=any(staff.sections)) then raise exception 'Column belongs to another department or QA section'; end if;
      if col=15 and p_cells->>15 is distinct from (case when p_cells->>14='Y' then staff.name else '' end) then raise exception 'Approved By must identify the releasing account'; end if;
      if col between 10 and 14 and coalesce(p_cells->>col,'') not in ('','Y','N','NA') then raise exception 'Invalid approval value'; end if;
      if col=16 and coalesce(p_cells->>16,'') not in ('','D','ND','P') then raise exception 'Invalid warehouse status'; end if;
      if col=16 and p_cells->>16='D' and rtrim(upper(btrim(coalesce(p_cells->>14,''))),'.')<>'Y' then raise exception 'QA release is required before warehouse dispatch'; end if;
      if old_row.id is not null and col<14 and rtrim(upper(btrim(coalesce(old_row.cells->>14,''))),'.')='Y' and p_cells->14 is not distinct from old_row.cells->14 then raise exception 'Reopen QA release before changing approved batch details'; end if;
    end if;
  end loop;
  if old_row.id is null or p_cells->14 is distinct from old_row.cells->14 then
    if coalesce(p_cells->>15,'') <> (case when p_cells->>14='Y' then staff.name else '' end) then raise exception 'Release must record the signed-in approver'; end if;
  end if;
  insert into public.fg_months(month) values(p_month) on conflict do nothing;
  select importing into is_importing from public.fg_months where month=p_month for update;
  if is_importing then raise exception 'This month is being imported; retry when import completes'; end if;
  if old_row.id is null then
    select coalesce(max(sequence),0)+1 into next_sequence from public.fg_tracking_rows where month=p_month;
    insert into public.fg_tracking_rows(id,month,sequence,cells,created_by)
      values(p_id,p_month,next_sequence,p_cells,p_actor) returning * into next_row;
  else
    update public.fg_tracking_rows set cells=p_cells,version=version+1,updated_at=now() where id=p_id returning * into next_row;
  end if;
  insert into public.fg_tracking_audit(row_id,month,actor_id,actor_name,action,reason,before_cells,after_cells)
    values(p_id,p_month,p_actor,staff.name,case when old_row.id is null then 'Batch created' else 'Batch updated' end,p_reason,old_row.cells,p_cells);
  return to_jsonb(next_row);
end $$;
revoke all on function public.fg_write_row(uuid,text,jsonb,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.fg_write_row(uuid,text,jsonb,integer,uuid,text) to service_role;
create function public.rm_link_material_supplier(p_actor uuid,p_material uuid,p_supplier uuid,p_version integer,p_reason text) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare material public.rm_materials;supplier public.rm_suppliers;before_value jsonb;after_value jsonb;begin
 perform private.rm_authorize(p_actor,'read');
 if not private.rm_can_add_masters(p_actor) then raise exception 'Material supplier-link access is required';end if;
 if coalesce(length(trim(p_reason)),0) not between 5 and 2000 then raise exception 'Supplier link reference / reason is required';end if;
 perform 1 from public.rm_number_config where id=1 for update;
 select * into material from public.rm_materials where id=p_material for update;
 select * into supplier from public.rm_suppliers where id=p_supplier for share;
 if material.id is null or p_version is distinct from material.version then raise exception 'Material changed. Refresh and retry';end if;
 if not material.active or supplier.id is null or not supplier.active or supplier.approval<>'Approved' then raise exception 'Choose an active material and approved active supplier';end if;
 if exists(select 1 from public.rm_material_suppliers where material_id=p_material and supplier_id=p_supplier and active) then raise exception 'This supplier is already linked';end if;
 before_value:=to_jsonb(material)||jsonb_build_object('suppliers',(select coalesce(jsonb_agg(supplier_id),'[]'::jsonb) from public.rm_material_suppliers where material_id=p_material and active));
 insert into public.rm_material_suppliers values(p_material,p_supplier,true) on conflict(material_id,supplier_id) do update set active=true;
 update public.rm_materials set version=version+1 where id=p_material returning * into material;
 after_value:=to_jsonb(material)||jsonb_build_object('suppliers',(select jsonb_agg(supplier_id) from public.rm_material_suppliers where material_id=p_material and active));
 perform private.rm_log(p_actor,'material',p_material::text,'Approved supplier linked',trim(p_reason),before_value,after_value);return after_value;
end $$;
revoke all on function public.rm_link_material_supplier(uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.rm_link_material_supplier(uuid,uuid,uuid,integer,text) to service_role;

