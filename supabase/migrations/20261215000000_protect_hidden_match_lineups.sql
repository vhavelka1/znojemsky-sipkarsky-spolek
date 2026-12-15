-- Stage 1: serve lineup data only through the authorized application API.
-- Keep the previous SELECT grants and publication membership for an exact rollback.
begin;
set local search_path = pg_catalog, public;
create schema if not exists private;
create table if not exists private.lineup_security_rollback (
  table_name text primary key,
  select_grants jsonb not null,
  was_published boolean not null
);
revoke all on private.lineup_security_rollback from public, anon, authenticated;
do $$ begin
  if to_regprocedure('public.match_sheet_update_summary(uuid,public.match_side,boolean,uuid,uuid,text,uuid,text,uuid)') is null then
    raise exception 'Missing match_sheet_update_summary function';
  end if;
end $$;
do $$ begin
  if has_function_privilege('anon','public.match_sheet_update_summary(uuid,public.match_side,boolean,uuid,uuid,text,uuid,text,uuid)','execute')
    or has_function_privilege('authenticated','public.match_sheet_update_summary(uuid,public.match_side,boolean,uuid,uuid,text,uuid,text,uuid)','execute')
    or not has_function_privilege('service_role','public.match_sheet_update_summary(uuid,public.match_side,boolean,uuid,uuid,text,uuid,text,uuid)','execute') then
    raise exception 'Summary function permissions differ from the approved production baseline';
  end if;
end $$;

do $$
declare v_name text; v_publication_all boolean;
begin
  select puballtables into v_publication_all from pg_publication where pubname = 'supabase_realtime';
  if coalesce(v_publication_all, false) then
    raise exception 'Cannot selectively secure an all-tables Realtime publication';
  end if;
  foreach v_name in array array['match_game_players','match_player_slots','match_game_achievements','match_sheet_audit_logs'] loop
    insert into private.lineup_security_rollback(table_name, select_grants, was_published)
    select v_name,
      coalesce((select jsonb_agg(jsonb_build_object('role', case when a.grantee=0 then 'PUBLIC' else r.rolname end, 'grantable', a.is_grantable))
        from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        left join pg_roles r on r.oid=a.grantee
        where a.privilege_type='SELECT' and (a.grantee=0 or r.rolname in ('anon','authenticated'))), '[]'::jsonb),
      exists (select 1 from pg_publication_tables p where p.pubname='supabase_realtime' and p.schemaname='public' and p.tablename=v_name)
    from pg_class c where c.oid=to_regclass(format('public.%I',v_name))
    on conflict (table_name) do nothing;
    if not found then
      if to_regclass(format('public.%I',v_name)) is null then raise exception 'Missing table %', v_name; end if;
    end if;
    execute format('revoke select on public.%I from public, anon, authenticated', v_name);
    if has_table_privilege('anon',format('public.%I',v_name),'select') or has_table_privilege('authenticated',format('public.%I',v_name),'select') then
      raise exception 'Sensitive table % remains readable through inherited grants',v_name;
    end if;
    if exists (select 1 from pg_publication_tables p where p.pubname='supabase_realtime' and p.schemaname='public' and p.tablename=v_name) then
      execute format('alter publication supabase_realtime drop table public.%I',v_name);
    end if;
  end loop;
end $$;
commit;
