-- Explicit create-only delegation; supplier approval and edits remain with QA managers.
create function private.rm_can_add_masters(p_actor uuid) returns boolean language sql stable set search_path=public,private,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=p_actor and p.active and (p.role_id in ('Administrator','QA Manager') or (p.role_id='QA Inspector' and exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='rm-add-masters' and u.allowed))) and exists(select 1 from public.user_plant_access a where a.user_id=p.id) and not exists(select 1 from public.user_permissions u where u.user_id=p.id and u.permission='settings' and not u.allowed));
$$;
revoke all on function private.rm_can_add_masters(uuid) from public,anon,authenticated;
grant execute on function private.rm_can_add_masters(uuid) to service_role;

create or replace function public.rm_write_master(p_actor uuid,p_kind text,p_data jsonb) returns jsonb language plpgsql set search_path=public,private,pg_temp as $$
declare entity_id uuid:=(p_data->>'id')::uuid;expected integer:=(p_data->>'version')::integer;old_value jsonb;next_value jsonb;sup_id uuid;begin
 if expected=0 and private.rm_can_add_masters(p_actor) then
  perform private.rm_authorize(p_actor,'read');
 else perform private.rm_authorize(p_actor,'master');end if;
 perform 1 from public.rm_number_config where id=1 for update;
 if (select role_id from public.profiles where id=p_actor) not in ('Administrator','QA Manager') then
  if expected is distinct from 0 then raise exception 'Delegated master access only allows adding new entries';end if;
  if p_kind='supplier' and p_data->>'approval' is distinct from 'Pending' then raise exception 'New suppliers must start Pending for QA approval';end if;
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

create or replace function public.rm_bootstrap(p_actor uuid) returns jsonb language plpgsql stable set search_path=public,private,pg_temp as $$
begin perform private.rm_authorize(p_actor,'read');return jsonb_build_object('canAddMasters',private.rm_can_add_masters(p_actor),'canSetNumber',private.rm_can_set_number(p_actor),'suppliers',coalesce((select jsonb_agg(to_jsonb(s) order by name) from public.rm_suppliers s),'[]'::jsonb),
 'materials',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('suppliers',(select coalesce(jsonb_agg(supplier_id),'[]'::jsonb) from public.rm_material_suppliers where material_id=m.id and active)) order by name) from public.rm_materials m),'[]'::jsonb),
 'mapping',(select jsonb_agg(to_jsonb(m)) from public.rm_plant_mapping m),'numbering',(select to_jsonb(c)-'id' from public.rm_number_config c where id=1));end $$;
