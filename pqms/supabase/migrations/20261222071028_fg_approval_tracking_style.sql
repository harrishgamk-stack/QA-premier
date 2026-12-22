-- Enforce the Celsis dash lock while retaining existing staff grants and Excel positions.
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
  -- Legacy imported tests survive unrelated edits. New/changed testing inputs
  -- must stay at the default dash until a Celsis result is selected.
  if (old_row.id is null or p_cells->5 is distinct from old_row.cells->5
      or p_cells->6 is distinct from old_row.cells->6
      or p_cells->7 is distinct from old_row.cells->7
      or p_cells->8 is distinct from old_row.cells->8)
      and btrim(coalesce(p_cells->>5,'')) in ('','-','—') then
    for col in 6..8 loop
      if btrim(coalesce(p_cells->>col,'')) not in ('','-','—') then
        raise exception 'Choose a Celsis result before editing the microbiology tests';
      end if;
      p_cells := jsonb_set(p_cells,array[col::text],to_jsonb('-'::text));
    end loop;
  end if;
  for col in 0..18 loop
    if (old_row.id is null and coalesce(p_cells->>col,'')<>'') or (old_row.id is not null and p_cells->col is distinct from old_row.cells->col) then
      section := case when col=1 then 'checks' when col<=9 then 'intake' when col<=13 then 'checks' when col<=15 then 'release' else 'warehouse' end;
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

-- Read only product names already saved in authorized Finished Goods history.
-- Return one JSON array so the REST row limit does not truncate suggestions.
create or replace function public.fg_product_names() returns jsonb
language sql stable security invoker set search_path=pg_catalog,public as $$
  select coalesce(jsonb_agg(name order by lower(name)), '[]'::jsonb)
  from (
    select distinct on (lower(name)) name
    from (
      select btrim(regexp_replace(cells->>4,'[[:space:]]+',' ','g')) as name, updated_at, id
      from public.fg_tracking_rows
      where jsonb_typeof(cells->4)='string' and deleted_at is null
    ) normalized
    where lower(name) not in ('','-','—','na','n/a')
    order by lower(name), updated_at desc, id
  ) products;
$$;
revoke all on function public.fg_product_names() from public,anon,authenticated;
grant execute on function public.fg_product_names() to service_role;
