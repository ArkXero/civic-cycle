-- queue_meeting_search_refresh() failed on every meetings title update with
-- 'record "new" has no field "meeting_id"'. PL/pgSQL resolves every field an
-- expression names when it plans the expression, so a CASE that only reads
-- new.meeting_id for child tables still fails on public.meetings. Each
-- BoardDocs refresh rewrites the title, so every import that saved content
-- was rolled back.
--
-- Branch with IF instead: a branch's statements are only planned when they run,
-- so meetings rows never touch meeting_id and DELETE never touches NEW.
create or replace function public.queue_meeting_search_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_target uuid;
  old_target uuid;
  target uuid;
begin
  if tg_table_name = 'meetings' then
    if tg_op <> 'DELETE' then
      new_target := new.id;
    end if;
    if tg_op <> 'INSERT' then
      old_target := old.id;
    end if;
  else
    if tg_op <> 'DELETE' then
      new_target := new.meeting_id;
    end if;
    if tg_op <> 'INSERT' then
      old_target := old.meeting_id;
    end if;
  end if;

  foreach target in array array_remove(array[new_target, old_target], null)
  loop
    if not exists (
      select 1 from public.meeting_search_index
      where meeting_id = target
        and refreshed_xid = pg_current_xact_id()
        and refreshed_stmt = statement_timestamp()
    ) then
      perform public.refresh_meeting_search_index(target);
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function public.queue_meeting_search_refresh() from public, anon, authenticated;
