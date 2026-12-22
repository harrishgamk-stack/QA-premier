-- Retain source keys, certificate numbers, product defaults and append-only history.
alter table public.coa_certificates add column deleted_at timestamptz;
alter table public.coa_certificates add column deleted_by uuid references public.profiles(id);
alter table public.fg_tracking_rows add column deleted_at timestamptz;
alter table public.fg_tracking_rows add column deleted_by uuid references public.profiles(id);
create index coa_active_updated_idx on public.coa_certificates(updated_at desc) where deleted_at is null;
create index fg_active_month_idx on public.fg_tracking_rows(month,sequence) where deleted_at is null;

create function private.guard_deleted_record() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 if old.deleted_at is not null and new.deleted_at is not null then
  raise exception 'Restore the deleted record before editing it' using errcode='40001';
 end if;
 return new;
end $$;
revoke all on function private.guard_deleted_record() from public,anon,authenticated;
grant execute on function private.guard_deleted_record() to service_role;
create trigger coa_deleted_edit_guard before update on public.coa_certificates for each row execute function private.guard_deleted_record();
create trigger fg_deleted_edit_guard before update on public.fg_tracking_rows for each row execute function private.guard_deleted_record();

create function public.pqms_set_record_deleted(p_module text,p_actor uuid,p_id uuid,p_expected integer,p_deleted boolean,p_reason text) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare caller public.profiles; staff public.fg_staff; certificate public.coa_certificates; tracking public.fg_tracking_rows;
 before_value jsonb; after_value jsonb; product_value jsonb; action_value text; is_importing boolean;
begin
 if current_user<>'service_role' then raise exception 'Service repository access required'; end if;
 select * into caller from public.profiles where id=p_actor and active;
 if caller.id is null or caller.role_id='Incoming Materials' then raise exception 'No active access to this module'; end if;
 if p_deleted is null or p_expected is null or p_expected<1 or length(btrim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Enter a reason of 5-500 characters and a current record version'; end if;
 action_value:=case when p_deleted then 'Record deleted' else 'Record restored' end;
 if p_module='coa' then
  if not private.can_use_coa(p_actor) then raise exception 'Certificate of Analysis access is required'; end if;
  select * into certificate from public.coa_certificates where id=p_id for update;
  if not found then raise exception 'Certificate is unavailable'; end if;
  if certificate.version<>p_expected or (certificate.deleted_at is not null)=p_deleted then raise exception 'Certificate changed; refresh and retry' using errcode='40001'; end if;
  before_value:=to_jsonb(certificate);
  update public.coa_certificates set deleted_at=case when p_deleted then now() else null end,deleted_by=case when p_deleted then p_actor else null end,version=version+1,updated_at=now(),updated_by=p_actor where id=p_id returning to_jsonb(coa_certificates.*) into after_value;
  select to_jsonb(p.*) into product_value from public.coa_products p where id=certificate.product_id;
  insert into public.coa_audit(certificate_id,actor_id,actor_name,reason,before_certificate,after_certificate,product_before,product_after)
   values(p_id,p_actor,caller.display_name,action_value||': '||btrim(p_reason),before_value,after_value,product_value,product_value);
 elsif p_module='fg' then
  select * into staff from public.fg_staff where user_id=p_actor and active;
  if caller.role_id<>'Administrator' and (staff.user_id is null or not array['intake','release']::text[] <@ staff.sections) then raise exception 'Batch intake and QA release access are required to delete or restore tracking records'; end if;
  -- Match the existing update path: row, then month. Imports skip existing source keys.
  select * into tracking from public.fg_tracking_rows where id=p_id for update;
  if not found then raise exception 'Tracking record is unavailable'; end if;
  select importing into is_importing from public.fg_months where month=tracking.month for update;
  if is_importing then raise exception 'This month is being imported; retry when import completes'; end if;
  if tracking.version<>p_expected or (tracking.deleted_at is not null)=p_deleted then raise exception 'Tracking record changed; refresh and retry' using errcode='40001'; end if;
  before_value:=to_jsonb(tracking);
  update public.fg_tracking_rows set deleted_at=case when p_deleted then now() else null end,deleted_by=case when p_deleted then p_actor else null end,version=version+1,updated_at=now() where id=p_id returning to_jsonb(fg_tracking_rows.*) into after_value;
  insert into public.fg_tracking_audit(row_id,month,actor_id,actor_name,action,reason,before_cells,after_cells,detail)
   values(p_id,tracking.month,p_actor,caller.display_name,action_value,btrim(p_reason),tracking.cells,tracking.cells,jsonb_build_object('before',before_value,'after',after_value));
 else raise exception 'Choose a valid module';
 end if;
 return after_value;
end $$;
revoke all on function public.pqms_set_record_deleted(text,uuid,uuid,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.pqms_set_record_deleted(text,uuid,uuid,integer,boolean,text) to service_role;
