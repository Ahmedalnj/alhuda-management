-- Performance and accounting fixes. Apply after 004_custom_categories.sql.
-- Safe to run more than once, and compatible with the previous version of the app.

-- 1) Lines are looked up by entry on every posting, reversal, and journal page.
create index if not exists journal_lines_entry_idx on public.journal_lines(journal_entry_id);
create index if not exists journal_entries_reversal_idx on public.journal_entries(reversal_of) where reversal_of is not null;

-- 2) Row-level security: resolve the caller's workspaces once per query instead of
--    calling is_workspace_member() for every row. Access rules stay the same.
create or replace function public.user_workspace_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select workspace_id from public.workspace_members where user_id = (select auth.uid());
$$;
revoke all on function public.user_workspace_ids() from public, anon;
grant execute on function public.user_workspace_ids() to authenticated;

do $$
declare p record; rule text;
begin
  for p in
    select tablename, policyname, qual, with_check from pg_catalog.pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') like '%is_workspace_member(%' or coalesce(with_check, '') like '%is_workspace_member(%')
  loop
    rule := format('(%I in (select public.user_workspace_ids()))', case when p.tablename = 'workspaces' then 'id' else 'workspace_id' end);
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || case when p.qual is not null then ' using ' || rule else '' end
      || case when p.with_check is not null then ' with check ' || rule else '' end;
  end loop;
end;
$$;

-- 3) Account totals. A reversed entry and its reversal must both count so they cancel out.
create or replace function public.get_account_balances(target_workspace uuid)
returns table(account_id uuid, debit numeric, credit numeric)
language sql stable set search_path = '' as $$
  select line.account_id, sum(line.debit), sum(line.credit)
  from public.journal_lines as line
  join public.journal_entries as entry on entry.id = line.journal_entry_id
  where line.workspace_id = target_workspace
    and entry.workspace_id = target_workspace
    and entry.status in ('posted', 'reversed')
  group by line.account_id;
$$;

-- 4) Post many source records in one request. Each entry succeeds or fails as a unit:
--    unchanged entries are skipped, changed entries are reversed and posted again.
--    entries: [{source_type, source_id, entry_date, description, lines:[{account_id, description, debit, credit}]}]
create or replace function public.post_source_journals(target_workspace uuid, entries jsonb, reversal_date date default current_date)
returns jsonb language plpgsql set search_path = '' as $$
declare
  item jsonb; current_entry record; new_id uuid; is_same boolean;
  posted_count integer := 0; unchanged_count integer := 0; failures jsonb := '[]'::jsonb;
begin
  if not public.is_workspace_member(target_workspace) then raise exception 'Workspace not found'; end if;
  for item in select value from jsonb_array_elements(entries) loop
    begin
      select e.id, e.status, e.entry_date, e.description into current_entry
      from public.journal_entries as e
      where e.workspace_id = target_workspace and e.source_type = item->>'source_type'
        and e.source_id = (item->>'source_id')::uuid and e.status <> 'reversed'
      for update;

      if found and current_entry.status = 'posted' then
        select current_entry.entry_date = (item->>'entry_date')::date
          and current_entry.description = item->>'description'
          and (select array_agg(row(l.account_id, l.debit, l.credit, coalesce(l.description, ''))::text order by row(l.account_id, l.debit, l.credit, coalesce(l.description, ''))::text)
               from public.journal_lines as l where l.journal_entry_id = current_entry.id)
            is not distinct from
              (select array_agg(row(n.account_id, n.debit, n.credit, coalesce(n.description, ''))::text order by row(n.account_id, n.debit, n.credit, coalesce(n.description, ''))::text)
               from jsonb_to_recordset(item->'lines') as n(account_id uuid, debit numeric(14,2), credit numeric(14,2), description text))
          into is_same;
        if is_same then unchanged_count := unchanged_count + 1; continue; end if;
        perform public.reverse_journal_entry(current_entry.id, reversal_date, left('عكس قيد: ' || (item->>'description'), 300));
      elsif found then
        delete from public.journal_entries where id = current_entry.id;
      end if;

      insert into public.journal_entries(workspace_id, entry_date, description, source_type, source_id, status)
      values (target_workspace, (item->>'entry_date')::date, item->>'description', item->>'source_type', (item->>'source_id')::uuid, 'draft')
      returning id into new_id;
      insert into public.journal_lines(workspace_id, journal_entry_id, account_id, description, debit, credit)
      select target_workspace, new_id, n.account_id, n.description, n.debit, n.credit
      from jsonb_to_recordset(item->'lines') as n(account_id uuid, debit numeric(14,2), credit numeric(14,2), description text);
      perform public.post_journal_entry(new_id);
      posted_count := posted_count + 1;
    exception when others then
      failures := failures || jsonb_build_object('source_type', item->>'source_type', 'source_id', item->>'source_id', 'description', item->>'description', 'message', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('posted', posted_count, 'unchanged', unchanged_count, 'errors', failures);
end;
$$;

-- 5) Reverse the active entries of several source records together (all or nothing).
--    sources: [{source_type, source_id, description}]
create or replace function public.reverse_source_journals(target_workspace uuid, sources jsonb, reversal_date date default current_date)
returns integer language plpgsql set search_path = '' as $$
declare item record; reversed_count integer := 0;
begin
  if not public.is_workspace_member(target_workspace) then raise exception 'Workspace not found'; end if;
  for item in
    select e.id, s.description
    from jsonb_to_recordset(sources) as s(source_type text, source_id uuid, description text)
    join public.journal_entries as e
      on e.workspace_id = target_workspace and e.source_type = s.source_type and e.source_id = s.source_id and e.status = 'posted'
  loop
    perform public.reverse_journal_entry(item.id, reversal_date, left('عكس قيد: ' || item.description, 300));
    reversed_count := reversed_count + 1;
  end loop;
  return reversed_count;
end;
$$;

revoke all on function public.get_account_balances(uuid), public.post_source_journals(uuid, jsonb, date), public.reverse_source_journals(uuid, jsonb, date) from public, anon;
grant execute on function public.get_account_balances(uuid), public.post_source_journals(uuid, jsonb, date), public.reverse_source_journals(uuid, jsonb, date) to authenticated;
