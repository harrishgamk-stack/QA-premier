-- Finished Goods has its own paginated repository. It does not enlarge the
-- incoming-material aggregate or grant FG staff access to incoming inspections.
insert into public.roles(id) values ('Finished Goods') on conflict do nothing;
create table public.fg_staff (
  staff_id text primary key, name text not null, email text not null unique,
  department text not null check(department in ('QA','Warehouse')),
  sections text[] not null check(sections <@ array['intake','checks','release','warehouse']::text[]),
  user_id uuid unique references public.profiles(id), active boolean not null default true
);
insert into public.fg_staff(staff_id,name,email,department,sections) values
 ('sabrina','Sabrina','sabrina@pc.my','QA',array['intake']),
 ('dee','Dee','dee@pc.my','QA',array['intake']),
 ('kj','KJ','kj@pc.my','QA',array['intake','checks','release']),
 ('rapidah','Rapidah','rapidah@pc.my','QA',array['checks']),
 ('fatimah','Fatimah','fatimah@pc.my','QA',array['checks']),
 ('aireen','Aireen','aireen@pc.my','QA',array['checks','release']),
 ('masitah','Masitah','masitah@pc.my','QA',array['checks','release']),
 ('ira','Ira','ira@pc.my','Warehouse',array['warehouse']),
 ('renuka','Renuka','renuka@pc.my','Warehouse',array['warehouse']),
 ('dines','Dines','dines@pc.my','Warehouse',array['warehouse']);
create table public.fg_months (
  month text primary key check(month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  template_key text not null default 'DEC', source_hash text, source_name text,
  importing boolean not null default false, expected_count integer,
  created_at timestamptz not null default now()
);
create table public.fg_tracking_rows (
  id uuid primary key default gen_random_uuid(), month text not null references public.fg_months(month),
  sequence integer not null check(sequence>0), cells jsonb not null check(jsonb_typeof(cells)='array' and jsonb_array_length(cells)=19),
  version integer not null default 1 check(version>0), source_row integer, source_name text,
  created_by uuid not null references public.profiles(id), updated_at timestamptz not null default now(),
  unique(month,sequence)
);
create index fg_rows_created_by_idx on public.fg_tracking_rows(created_by);
create table public.fg_tracking_audit (
  id uuid primary key default gen_random_uuid(), row_id uuid references public.fg_tracking_rows(id),
  month text not null, actor_id uuid not null references public.profiles(id), actor_name text not null,
  action text not null, reason text not null, before_cells jsonb, after_cells jsonb, detail jsonb,
  created_at timestamptz not null default now()
);
create index fg_audit_row_time_idx on public.fg_tracking_audit(row_id,created_at desc);
create index fg_audit_actor_idx on public.fg_tracking_audit(actor_id);
create index fg_audit_month_idx on public.fg_tracking_audit(month,created_at desc);
alter table public.fg_staff enable row level security;
alter table public.fg_months enable row level security;
alter table public.fg_tracking_rows enable row level security;
alter table public.fg_tracking_audit enable row level security;
revoke all on public.fg_staff,public.fg_months,public.fg_tracking_rows,public.fg_tracking_audit from public,anon,authenticated;
grant select,insert,update on public.fg_staff,public.fg_months,public.fg_tracking_rows to service_role;
revoke delete on public.fg_staff,public.fg_months,public.fg_tracking_rows from service_role;
grant select,insert on public.fg_tracking_audit to service_role;
revoke update,delete on public.fg_tracking_audit from service_role;
create trigger fg_audit_append_only before update or delete on public.fg_tracking_audit
  for each row execute function private.immutable_audit();

create function public.fg_write_row(p_id uuid,p_month text,p_cells jsonb,p_expected_version integer,p_actor uuid,p_reason text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare old_row public.fg_tracking_rows; next_row public.fg_tracking_rows; staff public.fg_staff;
  col integer; section text; next_sequence integer; is_importing boolean;
begin
  if current_user<>'service_role' then raise exception 'Service repository access required'; end if;
  select s.* into staff from public.fg_staff s join public.profiles p on p.id=s.user_id where s.user_id=p_actor and s.active and p.active;
  if not found then raise exception 'No active Finished Goods edit access'; end if;
  if p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or jsonb_typeof(p_cells)<>'array' or jsonb_array_length(p_cells)<>19 then raise exception 'Invalid tracking row'; end if;
  if length(btrim(coalesce(p_reason,'')))=0 or length(p_reason)>2000 then raise exception 'A change reason is required'; end if;
  if length(btrim(coalesce(p_cells->>0,'')))=0 or length(btrim(coalesce(p_cells->>4,'')))=0 then raise exception 'Batch No and Product are required'; end if;
  select * into old_row from public.fg_tracking_rows where id=p_id for update;
  if found then
    if old_row.month<>p_month or old_row.version<>p_expected_version then raise exception 'This batch changed; refresh before retrying' using errcode='40001'; end if;
  elsif p_expected_version<>0 or not ('intake'=any(staff.sections)) then
    raise exception 'Only the intake section can create batches';
  end if;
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

create function public.fg_import_rows(p_actor uuid,p_month text,p_rows jsonb,p_hash text,p_name text,p_template_key text,p_total integer)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare m public.fg_months; item jsonb; imported integer:=0; inserted integer; stored integer; actor_name text;
begin
  if current_user<>'service_role' then raise exception 'Service repository access required'; end if;
  select display_name into actor_name from public.profiles where id=p_actor and active and role_id='Administrator';
  if not found then raise exception 'Only Administrator can import historical workbooks'; end if;
  if p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_hash !~ '^[a-f0-9]{64}$' or p_total<1 or p_total>50000 or length(p_name)>255 then raise exception 'Invalid import metadata'; end if;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>250 then raise exception 'Import chunks contain up to 250 rows'; end if;
  if p_template_key not in ('JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC') then raise exception 'Invalid template key'; end if;
  insert into public.fg_months(month,importing,expected_count,source_hash,source_name,template_key)
    values(p_month,true,p_total,p_hash,p_name,p_template_key) on conflict do nothing;
  select * into m from public.fg_months where month=p_month for update;
  if m.source_hash is distinct from p_hash then raise exception 'Month already exists with another source; existing records were retained'; end if;
  if m.expected_count is distinct from p_total then raise exception 'Import row count changed'; end if;
  for item in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(item->'cells')<>'array' or jsonb_array_length(item->'cells')<>19 or (item->>'sequence')::integer<1 or (item->>'sequence')::integer>p_total or (item->>'source_row')::integer<1 then raise exception 'Invalid imported row'; end if;
    insert into public.fg_tracking_rows(month,sequence,cells,source_row,source_name,created_by)
      values(p_month,(item->>'sequence')::integer,item->'cells',(item->>'source_row')::integer,p_name,p_actor)
      on conflict(month,sequence) do nothing;
    get diagnostics inserted=row_count; imported:=imported+inserted;
  end loop;
  select count(*) into stored from public.fg_tracking_rows where month=p_month and source_row is not null;
  update public.fg_months set importing=(stored<p_total) where month=p_month;
  if imported>0 then
    insert into public.fg_tracking_audit(month,actor_id,actor_name,action,reason,detail)
      values(p_month,p_actor,actor_name,'Workbook imported',p_name,jsonb_build_object('source_hash',p_hash,'rows_added',imported,'stored',stored,'total',p_total));
  end if;
  return jsonb_build_object('imported',imported,'stored',stored,'complete',stored>=p_total);
end $$;
revoke all on function public.fg_import_rows(uuid,text,jsonb,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.fg_import_rows(uuid,text,jsonb,text,text,text,integer) to service_role;
