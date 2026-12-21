-- Deep search: make agenda items, extracted attachments and official motions
-- searchable, and rank/paginate/highlight results in one RPC.
--
-- agenda_items, meeting_documents and agenda_item_motions keep RLS with no
-- public read policy. search_meeting_content is SECURITY DEFINER and exposes
-- only short highlighted snippets, and only for summarized meetings whose
-- summary is published.

-- ── 1. Weighted search vectors ───────────────────────────────────────────────
-- The explicit regconfig keeps to_tsvector IMMUTABLE for generated columns.

alter table public.agenda_items
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('pg_catalog.english'::regconfig, coalesce(title, '')), 'A')
    || setweight(to_tsvector('pg_catalog.english'::regconfig, coalesce(recommended_action, '')), 'B')
    || setweight(to_tsvector('pg_catalog.english'::regconfig, left(coalesce(body_markdown, ''), 200000)), 'C')
  ) stored;

create index if not exists agenda_items_search_idx
  on public.agenda_items using gin (search_vector);

-- Attachment text is truncated so a very large PDF cannot exceed the 1 MB
-- tsvector limit and fail the write that stores its extraction.
alter table public.meeting_documents
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('pg_catalog.english'::regconfig, coalesce(title, '')), 'B')
    || setweight(to_tsvector('pg_catalog.english'::regconfig, left(coalesce(extracted_markdown, ''), 200000)), 'D')
  ) stored;

create index if not exists meeting_documents_search_idx
  on public.meeting_documents using gin (search_vector);

alter table public.agenda_item_motions
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('pg_catalog.english'::regconfig, coalesce(normalized_motion_text, '')), 'B')
    || setweight(
      to_tsvector('pg_catalog.english'::regconfig, coalesce(mover, '') || ' ' || coalesce(seconder, '')),
      'C'
    )
  ) stored;

create index if not exists agenda_item_motions_search_idx
  on public.agenda_item_motions using gin (search_vector);

-- ── 2. Snippet window helper ────────────────────────────────────────────────
-- ts_headline parses its whole input, which costs ~80 ms for a 60 KB
-- attachment. Highlight only the first window that actually matches: windows
-- overlap so a phrase that straddles a boundary still matches, and text with
-- no matching window (e.g. a phrase split oddly) falls back to the start.

create or replace function public.search_snippet_window(
  p_text text,
  p_query tsquery,
  p_window integer default 3000
)
returns text
language plpgsql
stable
parallel safe
set search_path = ''
as $$
declare
  total integer := coalesce(length(p_text), 0);
  pos integer := 1;
  piece text;
begin
  if total <= p_window then
    return p_text;
  end if;

  while pos <= total loop
    piece := substr(p_text, pos, p_window + 200);
    if to_tsvector('pg_catalog.english'::regconfig, piece) @@ p_query then
      return piece;
    end if;
    pos := pos + p_window;
  end loop;

  return left(p_text, p_window);
end;
$$;

revoke all on function public.search_snippet_window(text, tsquery, integer)
  from public, anon, authenticated;
grant execute on function public.search_snippet_window(text, tsquery, integer)
  to service_role;

-- ── 3. Ranked, highlighted search across every layer of a meeting ───────────

create or replace function public.search_meeting_content(
  p_query text,
  p_district_id text default null,
  p_body text default null,
  p_topic_ids uuid[] default null,
  p_sources text[] default null,
  p_sort text default 'relevance',
  p_limit integer default 9,
  p_offset integer default 0
)
returns table (
  meeting_id uuid,
  score real,
  hit_count integer,
  total_count bigint,
  hits jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  q tsquery;
  headline_opts constant text :=
    'StartSel=<mark>, StopSel=</mark>, MaxFragments=2, MaxWords=25, MinWords=8, FragmentDelimiter=" … "';
begin
  if p_query is null or length(btrim(p_query)) = 0 or length(p_query) > 200 then
    return;
  end if;

  -- websearch syntax: "quoted phrases", OR, -exclude.
  q := websearch_to_tsquery('pg_catalog.english'::regconfig, p_query);
  if numnode(q) = 0 then
    return; -- the query was only stop words
  end if;

  p_limit := least(greatest(coalesce(p_limit, 9), 1), 50);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  return query
  with eligible as (
    select m.id, m.meeting_date
    from public.meetings as m
    join public.summaries as s
      on s.meeting_id = m.id
     and s.published
    where m.status = 'summarized'
      and (p_district_id is null or m.district_id = p_district_id)
      and (p_body is null or m.body = p_body)
      and (
        p_topic_ids is null
        or cardinality(p_topic_ids) = 0
        or exists (
          select 1
          from public.meeting_topics as mt
          join public.topics as t on t.id = mt.topic_id and t.active
          where mt.meeting_id = m.id
            and mt.topic_id = any (p_topic_ids)
        )
      )
  ),
  matches as (
    -- ts_rank_cd normalization 32 maps every source onto 0..1 so the
    -- per-source weights below are comparable.
    select e.id as hit_meeting_id,
           'meeting'::text as source_type,
           e.id as source_id,
           null::text as item_order,
           null::text as url,
           'Meeting record'::text as label,
           ts_rank_cd(m.search_vector, q, 32) * 0.6 as rank
    from eligible as e
    join public.meetings as m on m.id = e.id
    where (p_sources is null or 'meeting' = any (p_sources))
      and m.search_vector @@ q

    union all

    select e.id, 'summary', s.id, null, null, 'Summary',
           ts_rank_cd(s.search_vector, q, 32) * 1.0
    from eligible as e
    join public.summaries as s on s.meeting_id = e.id
    where (p_sources is null or 'summary' = any (p_sources))
      and s.search_vector @@ q

    union all

    select e.id, 'agenda_item', ai.id, ai.item_order, null,
           'Agenda item ' || ai.item_order || ': ' || left(ai.title, 120),
           ts_rank_cd(ai.search_vector, q, 32) * 0.9
    from eligible as e
    join public.agenda_items as ai on ai.meeting_id = e.id
    where (p_sources is null or 'agenda_item' = any (p_sources))
      and ai.search_vector @@ q

    union all

    select e.id, 'motion', mo.id, ai.item_order, null,
           'Motion on ' || ai.item_order || ' – ' || mo.outcome
             || case
                  when mo.vote_yes is not null
                    then ' ' || mo.vote_yes || '-' || coalesce(mo.vote_no, 0)
                  else ''
                end,
           ts_rank_cd(mo.search_vector, q, 32) * 0.9
    from eligible as e
    join public.agenda_item_motions as mo on mo.meeting_id = e.id
    join public.agenda_items as ai on ai.id = mo.agenda_item_id
    where (p_sources is null or 'motion' = any (p_sources))
      and not mo.is_superseded
      and mo.search_vector @@ q

    union all

    select e.id, 'document', md.id, ai.item_order, md.source_url,
           'Attachment: ' || left(md.title, 120),
           ts_rank_cd(md.search_vector, q, 32) * 0.5
    from eligible as e
    join public.meeting_documents as md on md.meeting_id = e.id
    join public.agenda_items as ai on ai.id = md.agenda_item_id
    where (p_sources is null or 'document' = any (p_sources))
      and md.extraction_status = 'extracted'
      and md.search_vector @@ q
  ),
  per_meeting as (
    select h.hit_meeting_id, max(h.rank) as best, count(*) as n
    from matches as h
    group by h.hit_meeting_id
  ),
  scored as (
    select pm.hit_meeting_id,
           e.meeting_date,
           (
             pm.best
             + 0.1 * ln(1 + pm.n)
             -- small recency bonus that fades over about a year
             + 0.05 * exp(-greatest(current_date - e.meeting_date, 0) / 365.0)
           )::real as meeting_score,
           pm.n::integer as n,
           count(*) over () as total
    from per_meeting as pm
    join eligible as e on e.id = pm.hit_meeting_id
  ),
  page as (
    select sc.*
    from scored as sc
    order by
      case when p_sort = 'date' then 0 else sc.meeting_score end desc,
      sc.meeting_date desc,
      sc.hit_meeting_id
    limit p_limit
    offset p_offset
  )
  select pg.hit_meeting_id,
         pg.meeting_score,
         pg.n,
         pg.total,
         coalesce((
           -- Headlines are computed only for the top hits of rows on this page.
           select jsonb_agg(
                    jsonb_build_object(
                      'source_type', top.source_type,
                      'source_id', top.source_id,
                      'label', top.label,
                      'item_order', top.item_order,
                      'url', top.url,
                      'snippet', ts_headline(
                        'pg_catalog.english'::regconfig,
                        public.search_snippet_window(case top.source_type
                          when 'meeting' then (
                            select coalesce(x.title, '') || E'\n' || left(coalesce(x.transcript_text, ''), 200000)
                            from public.meetings as x where x.id = top.source_id
                          )
                          when 'summary' then (
                            select x.summary_text from public.summaries as x where x.id = top.source_id
                          )
                          when 'agenda_item' then (
                            select x.title || E'\n' || x.recommended_action || E'\n' || left(x.body_markdown, 200000)
                            from public.agenda_items as x where x.id = top.source_id
                          )
                          when 'motion' then (
                            select x.normalized_motion_text
                            from public.agenda_item_motions as x where x.id = top.source_id
                          )
                          when 'document' then (
                            -- Title first, matching the indexed vector, so a
                            -- title-only match still yields a highlighted snippet.
                            select x.title || E'\n' || left(coalesce(x.extracted_markdown, ''), 200000)
                            from public.meeting_documents as x where x.id = top.source_id
                          )
                        end, q),
                        q,
                        headline_opts
                      )
                    )
                    order by top.rank desc
                  )
           from (
             select h.*
             from matches as h
             where h.hit_meeting_id = pg.hit_meeting_id
             order by h.rank desc
             limit 3
           ) as top
         ), '[]'::jsonb)
  from page as pg
  order by
    case when p_sort = 'date' then 0 else pg.meeting_score end desc,
    pg.meeting_date desc,
    pg.hit_meeting_id;
end;
$$;

revoke all on function public.search_meeting_content(text, text, text, uuid[], text[], text, integer, integer)
  from public;
grant execute on function public.search_meeting_content(text, text, text, uuid[], text[], text, integer, integer)
  to anon, authenticated, service_role;
