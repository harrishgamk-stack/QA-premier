-- Supabase's optional event-trigger helper is internal platform infrastructure.
-- Event triggers still execute as their owner; API callers do not need EXECUTE.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
