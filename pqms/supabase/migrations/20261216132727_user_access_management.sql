alter table public.profiles add column can_manage_users boolean not null default false;
alter table public.profiles add column access_version integer not null default 1;
grant delete on public.user_plant_access,public.user_permissions to service_role;
create table public.user_access_audit (
  id uuid primary key default gen_random_uuid(), actor_id uuid not null references public.profiles(id),
  target_id uuid not null references public.profiles(id), reason text not null,
  before_access jsonb not null, after_access jsonb not null, created_at timestamptz not null default now()
);
alter table public.user_access_audit enable row level security;
revoke all on public.user_access_audit from public,anon,authenticated;
grant select,insert on public.user_access_audit to service_role;
create trigger user_access_audit_append_only before update or delete on public.user_access_audit
  for each row execute function private.immutable_audit();

-- Service-only, atomic permission updates. Actor privileges are re-read from
-- protected profiles; user-editable Auth metadata is never trusted.
create function public.pqms_update_user_access(p_actor uuid,p_change jsonb) returns void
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
  if (new_role='Finished Goods' and cardinality(plant_ids)>0) or (new_role<>'Finished Goods' and cardinality(plant_ids)=0) then raise exception 'Plant access must match the chosen role'; end if;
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
  insert into public.user_access_audit(actor_id,target_id,reason,before_access,after_access) values(p_actor,target_id,trim(p_change->>'reason'),before_value,p_change-'reason');
end $$;
revoke all on function public.pqms_update_user_access(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.pqms_update_user_access(uuid,jsonb) to service_role;
