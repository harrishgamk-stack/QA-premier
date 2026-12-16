-- PQMS Phase 1. Prepared for later deployment; no company data is seeded.
create schema if not exists private;
revoke all on schema private from public;
create table public.roles (id text primary key, permissions jsonb not null default '{}'::jsonb);
insert into public.roles(id) values ('QA Manager'),('QA Inspector'),('Laboratory'),('Warehouse'),('Plant Manager'),('Administrator');
create table public.plants (id text primary key check(id in ('A','C')), name text not null unique);
insert into public.plants values ('A','Plant A'),('C','Plant C');
create table public.profiles (id uuid primary key references auth.users(id), display_name text not null, role_id text not null references public.roles(id), active boolean not null default true, created_at timestamptz not null default now());
create table public.user_plant_access (user_id uuid references public.profiles(id), plant_id text references public.plants(id), primary key(user_id,plant_id));
create table public.user_permissions (user_id uuid references public.profiles(id), permission text not null, allowed boolean not null default false, primary key(user_id,permission));
create table public.suppliers (id text primary key, name text not null unique);
create table public.materials (id text primary key, code text not null, name text not null, category text not null check(category in ('RM','PM')), supplier_id text not null references public.suppliers(id), unique(code,supplier_id));
create table public.material_specifications (id text primary key references public.materials(id), material_id text not null references public.materials(id), created_at timestamptz not null default now());
create table public.specification_versions (id text primary key, specification_id text not null references public.material_specifications(id), revision integer not null check(revision>=0), status text not null check(status in ('Draft','Pending review','Approved','Superseded')), effective_date date not null, payload jsonb not null, unique(specification_id,revision));
create unique index one_active_spec_per_material on public.specification_versions(specification_id) where status='Approved';
create table public.inspection_templates (id text primary key references public.specification_versions(id), payload jsonb not null);
create table public.inspection_parameters (id text primary key, template_id text not null references public.inspection_templates(id), parameter_key text not null, payload jsonb not null, is_current boolean not null default true, unique(template_id,parameter_key));
create table public.import_batches (id text primary key, created_at timestamptz not null, filename text not null, payload jsonb not null);
create table public.incoming_receipts (id text primary key, grn text not null, plant_id text not null references public.plants(id), received_date date not null, unique(plant_id,grn));
create table public.incoming_receipt_items (id text primary key, receipt_id text not null references public.incoming_receipts(id), line_number text not null, supplier_batch text not null, material_id text not null references public.materials(id), quantity numeric not null check(quantity>0), uom text not null, payload jsonb not null, unique(receipt_id,line_number,supplier_batch));
create table public.inspection_lots (id text primary key, receipt_item_id text not null unique references public.incoming_receipt_items(id), plant_id text not null references public.plants(id), status text not null, conformity text check(conformity in ('Conform','Not Conform')), payload jsonb not null, created_at timestamptz not null);
create table public.document_verifications (id text primary key, lot_id text not null references public.inspection_lots(id), payload jsonb not null);
create table public.inspection_attempts (id text primary key, lot_id text not null references public.inspection_lots(id), attempt_number integer not null check(attempt_number>0), parent_attempt_id text references public.inspection_attempts(id), specification_version_id text references public.specification_versions(id), payload jsonb not null, unique(lot_id,attempt_number));
create table public.sampling_plans (id text primary key references public.inspection_attempts(id), payload jsonb not null);
create table public.aql_reference_tables (id text primary key, min_lot bigint not null, max_lot bigint not null, approved_by text not null, source_reference text not null, payload jsonb not null, check(min_lot>0 and max_lot>=min_lot));
create table public.attribute_inspections (id text primary key references public.inspection_attempts(id), payload jsonb not null);
create table public.variable_inspections (id text primary key references public.inspection_attempts(id), payload jsonb not null);
create table public.functional_inspections (id text primary key references public.inspection_attempts(id), payload jsonb not null);
create table public.laboratory_results (id text primary key references public.inspection_attempts(id), payload jsonb not null);
create table public.sample_measurements (id text primary key, attempt_id text not null references public.inspection_attempts(id), parameter_key text not null, sample_number integer not null, result text not null, is_current boolean not null default true, unique(attempt_id,parameter_key,sample_number));
create table public.inspection_reviews (id text primary key references public.inspection_attempts(id), reviewer text not null, reviewed_at timestamptz not null, payload jsonb not null);
create table public.material_dispositions (id text primary key references public.inspection_attempts(id), lot_id text not null references public.inspection_lots(id), disposition text not null check(disposition in ('Approved','Re-sampling','Quarantined','Rejected')), payload jsonb not null);
create table public.approved_stickers (id text primary key, reference text not null unique, lot_id text not null references public.inspection_lots(id), issued_at timestamptz not null, payload jsonb not null);
create table public.sticker_print_history (id text primary key, sticker_id text not null references public.approved_stickers(id), printed_at timestamptz not null, payload jsonb not null);
create table public.sap_release_records (id text primary key references public.inspection_lots(id), confirmed_by text not null, confirmed_at timestamptz not null, sap_reference text not null, payload jsonb not null);
create table public.warehouse_release_records (id text primary key references public.inspection_lots(id), released_by text not null, released_at timestamptz not null, reference text not null, payload jsonb not null);
create table public.nonconformance_reports (id text primary key, reference text not null unique, lot_id text not null references public.inspection_lots(id), attempt_id text not null references public.inspection_attempts(id), status text not null, payload jsonb not null);
create table public.attachments (id text primary key, lot_id text not null references public.inspection_lots(id), path text not null unique, mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png')), size_bytes bigint not null check(size_bytes between 1 and 10485760), uploaded_by uuid references public.profiles(id), payload jsonb not null);
create table public.notifications (id text primary key, user_id uuid references public.profiles(id), lot_id text references public.inspection_lots(id), read_at timestamptz, payload jsonb not null);
create table public.audit_logs (id text primary key, lot_id text references public.inspection_lots(id), actor_id uuid references public.profiles(id), action text not null, created_at timestamptz not null, previous_value jsonb, new_value jsonb, reason text not null default '', payload jsonb not null);
create table public.workflow_state (id integer primary key check(id=1), version integer not null default 0, state jsonb not null, updated_at timestamptz not null default now());
insert into public.workflow_state(id,state) values(1,'{"version":0,"lots":[],"specs":[],"plans":[],"stickers":[],"ncrs":[],"attachments":[],"audit":[],"imports":[],"settings":{"overdueDays":3,"stickerWidth":100,"stickerHeight":70}}');

create index receipt_items_material_idx on public.incoming_receipt_items(material_id);
create index lot_plant_status_idx on public.inspection_lots(plant_id,status);
create index attempts_lot_idx on public.inspection_attempts(lot_id);
create index attempts_spec_idx on public.inspection_attempts(specification_version_id);
create index ncr_lot_idx on public.nonconformance_reports(lot_id,status);
create index attachments_lot_idx on public.attachments(lot_id);
create index stickers_lot_idx on public.approved_stickers(lot_id);
create index audit_lot_time_idx on public.audit_logs(lot_id,created_at desc);
create index audit_actor_idx on public.audit_logs(actor_id);
create index plant_access_plant_idx on public.user_plant_access(plant_id);

-- Clients do not write controlled tables. The Edge Function validates commands,
-- then invokes the service-only transactional repository below.
do $$ declare r record; begin
  for r in select unnest(array['roles','plants','profiles','user_plant_access','user_permissions','suppliers','materials','material_specifications','specification_versions','inspection_templates','inspection_parameters','import_batches','incoming_receipts','incoming_receipt_items','inspection_lots','document_verifications','inspection_attempts','sampling_plans','aql_reference_tables','attribute_inspections','variable_inspections','functional_inspections','laboratory_results','sample_measurements','inspection_reviews','material_dispositions','approved_stickers','sticker_print_history','sap_release_records','warehouse_release_records','nonconformance_reports','attachments','notifications','audit_logs','workflow_state']) as tablename loop
    execute format('alter table public.%I enable row level security',r.tablename);
    execute format('revoke all on public.%I from anon, authenticated',r.tablename);
    execute format('grant select, insert, update on public.%I to service_role',r.tablename);
      execute format('revoke delete on public.%I from service_role',r.tablename);
  end loop;
end $$;

create function private.can_access_plant(p_plant text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null and exists(select 1 from public.profiles p join public.user_plant_access g on g.user_id=p.id where p.id=auth.uid() and p.active and g.plant_id=p_plant);
$$;
create function private.can_upload(p_plant text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null and private.can_access_plant(p_plant) and exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.role_id in ('QA Manager','QA Inspector','Warehouse','Laboratory'));
$$;
create function private.can_read_file(p_path text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null and exists(select 1 from public.attachments a join public.inspection_lots l on l.id=a.lot_id join public.profiles p on p.id=auth.uid() where a.path=p_path and p.active and private.can_access_plant(l.plant_id) and (p.role_id<>'Laboratory' or l.payload->>'assigned'=p.id::text));
$$;
revoke all on function private.can_access_plant(text),private.can_upload(text),private.can_read_file(text) from public;
grant usage on schema private to authenticated,service_role;
grant execute on function private.can_access_plant(text),private.can_upload(text),private.can_read_file(text) to authenticated,service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('qa-documents','qa-documents',false,10485760,array['application/pdf','image/jpeg','image/png']) on conflict(id) do nothing;
create policy qa_private_upload on storage.objects for insert to authenticated with check(bucket_id='qa-documents' and private.can_upload((storage.foldername(name))[1]) and array_length(storage.foldername(name),1)=1);
create policy qa_private_read on storage.objects for select to authenticated using(bucket_id='qa-documents' and private.can_read_file(name));
-- No replacement, delete or public download policy. Evidence is versioned by new paths.

create function public.pqms_commit(p_expected_version integer,p_state jsonb,p_actor uuid) returns integer
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare current_version integer; l jsonb; sp jsonb; a jsonb; p jsonb; r jsonb; v jsonb; st jsonb; n jsonb; ev jsonb; doc jsonb; item jsonb; plant_code text; receipt_id text; material_id text; idx integer; j integer;
begin
  if current_user<>'service_role' then raise exception 'Service repository access required'; end if;
  if not exists(select 1 from public.profiles where id=p_actor and active) then raise exception 'Inactive account'; end if;
  select version into current_version from public.workflow_state where id=1 for update;
  if current_version<>p_expected_version or (p_state->>'version')::integer<>p_expected_version+1 then raise exception 'Workspace changed; refresh and retry' using errcode='40001'; end if;
  if (p_state->'audit'->0->>'actorId')<>p_actor::text then raise exception 'Audit actor mismatch'; end if;
  -- Supersede before inserting the next approved version to preserve the unique constraint.
  for sp in select value from jsonb_array_elements(p_state->'specs') loop
    if sp->>'status'='Superseded' then update public.specification_versions set status='Superseded',payload=sp where id=sp->>'id'; end if;
  end loop;
  for sp in select value from jsonb_array_elements(p_state->'specs') loop
    material_id:=(sp->>'code')||'|'||(sp->>'supplier');
    insert into public.suppliers values(sp->>'supplier',sp->>'supplier') on conflict(id) do nothing;
    insert into public.materials values(material_id,sp->>'code',sp->>'name',sp->>'category',sp->>'supplier') on conflict(id) do nothing;
    insert into public.material_specifications(id,material_id) values(material_id,material_id) on conflict(id) do nothing;
    insert into public.specification_versions values(sp->>'id',material_id,(sp->>'revision')::integer,sp->>'status',(sp->>'effective')::date,sp) on conflict(id) do update set status=excluded.status,payload=excluded.payload;
    insert into public.inspection_templates values(sp->>'id',sp->'parameters') on conflict(id) do update set payload=excluded.payload;
    update public.inspection_parameters set is_current=false where template_id=sp->>'id';
    for p in select value from jsonb_array_elements(sp->'parameters') loop
      insert into public.inspection_parameters values((sp->>'id')||'|'||(p->>'id'),sp->>'id',p->>'id',p,true) on conflict(id) do update set payload=excluded.payload,is_current=true;
    end loop;
  end loop;
  for l in select value from jsonb_array_elements(p_state->'lots') loop
    plant_code:=case l->>'plant' when 'Plant A' then 'A' else 'C' end;
    receipt_id:=plant_code||'|'||(l->>'grn');material_id:=(l->>'code')||'|'||(l->>'supplier');
    insert into public.suppliers values(l->>'supplier',l->>'supplier') on conflict(id) do nothing;
    insert into public.materials values(material_id,l->>'code',l->>'name',l->>'category',l->>'supplier') on conflict(id) do nothing;
    insert into public.incoming_receipts values(receipt_id,l->>'grn',plant_code,(l->>'received')::date) on conflict(id) do nothing;
    insert into public.incoming_receipt_items values(l->>'id',receipt_id,l->>'line',l->>'batch',material_id,(l->>'quantity')::numeric,l->>'uom',l) on conflict(id) do update set quantity=excluded.quantity,uom=excluded.uom,payload=excluded.payload;
    insert into public.inspection_lots values(l->>'id',l->>'id',plant_code,l->>'status',l->>'conformity',l,(l->>'createdAt')::timestamptz) on conflict(id) do update set status=excluded.status,conformity=excluded.conformity,payload=excluded.payload;
    for doc in select value from jsonb_array_elements(l->'documents') loop
      insert into public.document_verifications values((l->>'id')||'|'||(doc->>'name'),l->>'id',doc) on conflict(id) do update set payload=excluded.payload;
    end loop;
    for a in select value from jsonb_array_elements(l->'attempts') loop
      insert into public.inspection_attempts values(a->>'id',l->>'id',(a->>'number')::integer,a->>'parentId',a->'spec'->>'id',a) on conflict(id) do update set payload=excluded.payload;
      insert into public.sampling_plans values(a->>'id',jsonb_build_object('aql',a->'aql','startedAt',a->'startedAt','specification',a->'spec'->>'id')) on conflict(id) do update set payload=excluded.payload;
      insert into public.attribute_inspections values(a->>'id',jsonb_build_object('defects',a->'defects','checked',a->'attributeChecked','aql',a->'aql')) on conflict(id) do update set payload=excluded.payload;
      insert into public.variable_inspections values(a->>'id','[]') on conflict(id) do update set payload='[]'::jsonb;
      insert into public.functional_inspections values(a->>'id','[]') on conflict(id) do update set payload='[]'::jsonb;
      insert into public.laboratory_results values(a->>'id','[]') on conflict(id) do update set payload='[]'::jsonb;
      update public.sample_measurements set is_current=false where attempt_id=a->>'id';
      for r in select value from jsonb_array_elements(a->'readings') loop
        select value into p from jsonb_array_elements(a->'spec'->'parameters') where value->>'id'=r->>'parameterId';
        if p->>'group'='Variable' then update public.variable_inspections set payload=payload||jsonb_build_array(r) where id=a->>'id' and not payload@>jsonb_build_array(r); end if;
        if p->>'group'='Functional' then update public.functional_inspections set payload=payload||jsonb_build_array(r) where id=a->>'id' and not payload@>jsonb_build_array(r); end if;
        if p->>'group'='Laboratory' then update public.laboratory_results set payload=payload||jsonb_build_array(r) where id=a->>'id' and not payload@>jsonb_build_array(r); end if;
        idx:=0;for v in select value from jsonb_array_elements(r->'values') loop
          idx:=idx+1;insert into public.sample_measurements values((a->>'id')||'|'||(r->>'parameterId')||'|'||idx,a->>'id',r->>'parameterId',idx,v#>>'{}',true) on conflict(id) do update set result=excluded.result,is_current=true;
        end loop;
      end loop;
      if a->>'closedAt' is not null then
        insert into public.inspection_reviews values(a->>'id',a->>'reviewedBy',(a->>'closedAt')::timestamptz,a) on conflict(id) do nothing;
        insert into public.material_dispositions values(a->>'id',l->>'id',case when a=(l->'attempts'->-1) then l->>'disposition' else 'Re-sampling' end,a) on conflict(id) do nothing;
      end if;
    end loop;
    if l->'sap' is not null then insert into public.sap_release_records values(l->>'id',l->'sap'->>'by',(l->'sap'->>'at')::timestamptz,l->'sap'->>'reference',l->'sap') on conflict(id) do nothing; end if;
    if l->'warehouse' is not null then insert into public.warehouse_release_records values(l->>'id',l->'warehouse'->>'by',(l->'warehouse'->>'at')::timestamptz,l->'warehouse'->>'reference',l->'warehouse') on conflict(id) do nothing; end if;
  end loop;
  for p in select value from jsonb_array_elements(p_state->'plans') loop
    insert into public.aql_reference_tables values(p->>'id',(p->>'minLot')::bigint,(p->>'maxLot')::bigint,p->>'approvedBy',p->>'reference',p) on conflict(id) do nothing;
  end loop;
  for st in select value from jsonb_array_elements(p_state->'stickers') loop
    insert into public.approved_stickers values(st->>'id',st->>'reference',st->>'lotId',(st->>'issuedAt')::timestamptz,st) on conflict(id) do update set payload=excluded.payload;
    idx:=0;for ev in select value from jsonb_array_elements(st->'prints') loop
      idx:=idx+1;insert into public.sticker_print_history values((st->>'id')||'|'||idx,st->>'id',(ev->>'at')::timestamptz,ev) on conflict(id) do nothing;
    end loop;
  end loop;
  for n in select value from jsonb_array_elements(p_state->'ncrs') loop
    insert into public.nonconformance_reports values(n->>'id',n->>'reference',n->>'lotId',n->>'attemptId',n->>'status',n) on conflict(id) do update set status=excluded.status,payload=excluded.payload;
  end loop;
  for item in select value from jsonb_array_elements(p_state->'attachments') loop
    insert into public.attachments values(item->>'id',item->>'lotId',item->>'path',item->>'type',(item->>'size')::bigint,p_actor,item) on conflict(id) do nothing;
  end loop;
  for item in select value from jsonb_array_elements(p_state->'imports') loop
    insert into public.import_batches values(item->>'id',(item->>'at')::timestamptz,item->>'name',item) on conflict(id) do nothing;
  end loop;
  for ev in select value from jsonb_array_elements(p_state->'audit') loop
    insert into public.audit_logs values(ev->>'id',ev->>'lotId',(ev->>'actorId')::uuid,ev->>'action',(ev->>'at')::timestamptz,ev->'before',ev->'after',coalesce(ev->>'reason',''),ev) on conflict(id) do nothing;
  end loop;
  update public.workflow_state set state=p_state,version=p_expected_version+1,updated_at=now() where id=1;
  return p_expected_version+1;
end;
$$;
revoke all on function public.pqms_commit(integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.pqms_commit(integer,jsonb,uuid) to service_role;

-- Additional protection: even a repository mistake cannot update/delete audit rows.
create function private.immutable_audit() returns trigger language plpgsql set search_path=pg_catalog as $$ begin raise exception 'Controlled audit records are append-only'; end $$;
create trigger audit_append_only before update or delete on public.audit_logs for each row execute function private.immutable_audit();
revoke all on function private.immutable_audit() from public;

create function private.immutable_completed_attempt() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  if old.payload->>'closedAt' is not null and new.payload is distinct from old.payload then
    raise exception 'Completed inspection attempts are immutable';
  end if;
  return new;
end $$;
create trigger completed_attempt_locked before update on public.inspection_attempts for each row execute function private.immutable_completed_attempt();
revoke all on function private.immutable_completed_attempt() from public;

create function private.immutable_approved_specification() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  if old.status in ('Approved','Superseded') and (
    (new.payload - 'status') is distinct from (old.payload - 'status')
    or new.status not in ('Approved','Superseded')
  ) then raise exception 'Approved specification contents are immutable; create a revision'; end if;
  return new;
end $$;
create trigger approved_specification_locked before update on public.specification_versions for each row execute function private.immutable_approved_specification();
revoke all on function private.immutable_approved_specification() from public;
