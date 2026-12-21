-- Meeting-level search index.
--
-- search_meeting_content used to rank every matching agenda item, motion and
-- attachment before choosing a page. At production size (~2,600 meetings,
-- ~52,000 agenda items) a common query such as "school board" matched every
-- agenda item and took 2-6 s, past the anon statement timeout.
--
-- This migration keeps one row per meeting with per-source aggregate vectors
-- (for matching, via GIN) and a small rank_vector of high-signal text (for
-- scoring). Search matches and ranks at most one row per meeting, then looks
-- at individual agenda items, motions and attachments only for the meetings
-- on the requested page. Deferred constraint triggers rebuild a meeting's row
-- once per transaction, after all of an import's writes.

-- ── 1. Helpers ───────────────────────────────────────────────────────────────

create aggregate public.tsvector_concat_agg(tsvector) (
  sfunc = pg_catalog.tsvector_concat,
  stype = tsvector,
  initcond = ''
);

-- Terms of a query, for highlighting and per-row filtering.
--   p_negated = false: the positive lexemes, OR'd ('budget').
--   p_negated = true:  the negated clauses, OR'd, each kept intact so a
--                      negated phrase excludes only the phrase
--                      ('bus' <-> 'contract', not 'bus' | 'contract').
-- websearch_to_tsquery('budget -"bus contract"') is
-- 'budget' & !( 'bus' <-> 'contract' ).
create or replace function public.search_query_terms(p_query tsquery, p_negated boolean default false)
returns tsquery
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  src text := p_query::text;
  n integer := length(src);
  i integer := 1;
  j integer;
  level integer;
  ch text;
  depth_negated boolean[] := array[false];
  pending_not boolean := false;
  terms text[] := '{}';
begin
  while i <= n loop
    ch := substr(src, i, 1);
    if ch = '''' then
      -- Quoted lexeme ('' escapes a quote), then an optional :* or :AB suffix.
      j := i + 1;
      while j <= n loop
        if substr(src, j, 1) = '''' then
          exit when substr(src, j + 1, 1) <> '''';
          j := j + 1;
        end if;
        j := j + 1;
      end loop;
      if p_negated then
        if pending_not and not depth_negated[cardinality(depth_negated)] then
          terms := terms || substr(src, i, j - i + 1);
        end if;
      elsif not (depth_negated[cardinality(depth_negated)] <> pending_not) then
        terms := terms || substr(src, i, j - i + 1);
      end if;
      pending_not := false;
      i := j + 1;
      if substr(src, i, 1) = ':' then
        i := i + 1;
        while i <= n and substr(src, i, 1) ~ '[*A-D]' loop
          i := i + 1;
        end loop;
      end if;
    elsif ch = '!' then
      pending_not := not pending_not;
      i := i + 1;
    elsif ch = '(' then
      if p_negated and pending_not and not depth_negated[cardinality(depth_negated)] then
        -- Copy the whole negated group, skipping quoted lexemes.
        level := 0;
        j := i;
        while j <= n loop
          ch := substr(src, j, 1);
          if ch = '''' then
            j := j + 1;
            while j <= n loop
              if substr(src, j, 1) = '''' then
                exit when substr(src, j + 1, 1) <> '''';
                j := j + 1;
              end if;
              j := j + 1;
            end loop;
          elsif ch = '(' then
            level := level + 1;
          elsif ch = ')' then
            level := level - 1;
            exit when level = 0;
          end if;
          j := j + 1;
        end loop;
        terms := terms || substr(src, i, j - i + 1);
        pending_not := false;
        i := j + 1;
      else
        depth_negated := depth_negated
          || (depth_negated[cardinality(depth_negated)] <> pending_not);
        pending_not := false;
        i := i + 1;
      end if;
    elsif ch = ')' then
      depth_negated := depth_negated[1:greatest(cardinality(depth_negated) - 1, 1)];
      i := i + 1;
    else
      i := i + 1;
    end if;
  end loop;

  if cardinality(terms) = 0 then
    return null;
  end if;
  return array_to_string(terms, ' | ')::tsquery;
end;
$$;

-- Same behaviour as before, but positive terms now come from
-- search_query_terms, which handles negated groups.
create or replace function public.search_snippet(
  p_text text,
  p_query tsquery,
  p_options text,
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
  piece_vector tsvector;
  any_term tsquery := public.search_query_terms(p_query);
  chosen text;
  first_any text;
begin
  if total <= p_window then
    chosen := p_text;
  else
    while pos <= total loop
      piece := substr(p_text, pos, p_window + 200);
      piece_vector := to_tsvector('pg_catalog.english'::regconfig, piece);
      if piece_vector @@ p_query then
        chosen := piece;
        exit;
      end if;
      if first_any is null and any_term is not null and piece_vector @@ any_term then
        first_any := piece;
      end if;
      pos := pos + p_window;
    end loop;
    chosen := coalesce(chosen, first_any, left(p_text, p_window));
  end if;

  if any_term is not null
     and not (to_tsvector('pg_catalog.english'::regconfig, coalesce(chosen, '')) @@ p_query) then
    return ts_headline('pg_catalog.english'::regconfig, chosen, any_term, p_options);
  end if;
  return ts_headline('pg_catalog.english'::regconfig, chosen, p_query, p_options);
end;
$$;

-- Concatenate vectors in order, staying under the 1 MB tsvector limit: a
-- vector that no longer fits is added stripped (lexemes only, so plain-word
-- queries still match; phrases cannot), and skipped if even that won't fit.
create or replace function public.search_concat_bounded(
  p_vectors tsvector[],
  out vec tsvector,
  out complete boolean
)
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  part tsvector;
begin
  vec := '';
  complete := true;
  begin
    select public.tsvector_concat_agg(v) into vec
    from unnest(p_vectors) with ordinality as u(v, n);
    vec := coalesce(vec, '');
    return;
  exception when program_limit_exceeded then
    null; -- fall through to the bounded path
  end;

  foreach part in array p_vectors loop
    begin
      vec := vec || coalesce(part, '');
    exception when program_limit_exceeded then
      begin
        vec := vec || strip(part);
      exception when program_limit_exceeded then
        -- No room left for this vector: searches must check this source's
        -- rows directly for this meeting.
        complete := false;
      end;
    end;
  end loop;
end;
$$;

-- ── 2. Index table ───────────────────────────────────────────────────────────

create table public.meeting_search_index (
  meeting_id uuid primary key references public.meetings(id) on delete cascade,
  rank_vector tsvector not null default '',
  agenda_vector tsvector not null default '',
  motion_vector tsvector not null default '',
  document_vector tsvector not null default '',
  -- false when a source's aggregate had to omit rows (1 MB tsvector limit)
  agenda_complete boolean not null default true,
  motion_complete boolean not null default true,
  document_complete boolean not null default true,
  refreshed_xid xid8,
  refreshed_stmt timestamptz,
  refreshed_at timestamptz not null default now()
);

alter table public.meeting_search_index enable row level security;
revoke all on table public.meeting_search_index from public, anon, authenticated;
grant select, insert, update, delete on table public.meeting_search_index to service_role;

create index meeting_search_index_agenda_idx on public.meeting_search_index using gin (agenda_vector);
create index meeting_search_index_motion_idx on public.meeting_search_index using gin (motion_vector);
create index meeting_search_index_document_idx on public.meeting_search_index using gin (document_vector);

-- Rebuild one meeting's row from the per-row vectors.
create or replace function public.refresh_meeting_search_index(p_meeting_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_rank tsvector;
  v_agenda record;
  v_motion record;
  v_document record;
begin
  -- Serialize refreshes of one meeting. Concurrent writers to different rows
  -- of the same meeting flush at commit; without this lock each could build
  -- the index row from a snapshot missing the other's rows, and the later
  -- upsert would overwrite the newer content. Under READ COMMITTED every
  -- statement below takes a fresh snapshot after the lock is granted, so it
  -- sees the other transaction's committed rows.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('meeting_search_index:' || p_meeting_id::text, 0)
  );
  select m.title into v_title from public.meetings as m where m.id = p_meeting_id;
  if not found then
    delete from public.meeting_search_index where meeting_id = p_meeting_id;
    return;
  end if;

  -- High-signal text only, so scoring stays cheap: title, summary and topics,
  -- agenda titles and recommended actions, motions.
  v_rank := (public.search_concat_bounded(
    array[
      setweight(to_tsvector('pg_catalog.english'::regconfig, coalesce(v_title, '')), 'A'),
      coalesce((select setweight(s.search_vector, 'A') from public.summaries as s where s.meeting_id = p_meeting_id), '')
    ]
    || array(
      select setweight(to_tsvector('pg_catalog.english'::regconfig, ai.title), 'A')
          || setweight(to_tsvector('pg_catalog.english'::regconfig, ai.recommended_action), 'B')
      from public.agenda_items as ai
      where ai.meeting_id = p_meeting_id
      order by ai.item_order, ai.id
    )
    || array(
      select mo.search_vector
      from public.agenda_item_motions as mo
      where mo.meeting_id = p_meeting_id and not mo.is_superseded
      order by mo.agenda_item_id, mo.source_ordinal
    )
  )).vec;

  select * into v_agenda from public.search_concat_bounded(array(
    select ai.search_vector from public.agenda_items as ai
    where ai.meeting_id = p_meeting_id order by ai.item_order, ai.id
  ));
  select * into v_motion from public.search_concat_bounded(array(
    select mo.search_vector from public.agenda_item_motions as mo
    where mo.meeting_id = p_meeting_id and not mo.is_superseded
    order by mo.agenda_item_id, mo.source_ordinal
  ));
  select * into v_document from public.search_concat_bounded(array(
    select md.search_vector from public.meeting_documents as md
    where md.meeting_id = p_meeting_id and md.extraction_status = 'extracted'
    order by md.agenda_item_id, md.id
  ));

  insert into public.meeting_search_index as msi (
    meeting_id, rank_vector, agenda_vector, motion_vector, document_vector,
    agenda_complete, motion_complete, document_complete,
    refreshed_xid, refreshed_stmt, refreshed_at
  )
  values (
    p_meeting_id,
    v_rank,
    v_agenda.vec,
    v_motion.vec,
    v_document.vec,
    v_agenda.complete,
    v_motion.complete,
    v_document.complete,
    pg_current_xact_id(),
    statement_timestamp(),
    now()
  )
  on conflict (meeting_id) do update
    set rank_vector = excluded.rank_vector,
        agenda_vector = excluded.agenda_vector,
        motion_vector = excluded.motion_vector,
        document_vector = excluded.document_vector,
        agenda_complete = excluded.agenda_complete,
        motion_complete = excluded.motion_complete,
        document_complete = excluded.document_complete,
        refreshed_xid = excluded.refreshed_xid,
        refreshed_stmt = excluded.refreshed_stmt,
        refreshed_at = excluded.refreshed_at;
end;
$$;

-- Deferred trigger: rebuild each touched meeting once per transaction, at
-- commit, after all of an import's row-by-row writes. Every deferred trigger
-- that fires in the same flush (commit, or SET CONSTRAINTS ... IMMEDIATE)
-- shares the transaction id and statement timestamp, so the first one
-- rebuilds and the rest skip; a later flush in the same transaction
-- rebuilds again.
create or replace function public.queue_meeting_search_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  foreach target in array array_remove(array[
    case when tg_op <> 'DELETE' then
      case when tg_table_name = 'meetings' then new.id else new.meeting_id end
    end,
    case when tg_op <> 'INSERT' then
      case when tg_table_name = 'meetings' then old.id else old.meeting_id end
    end
  ], null)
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

create constraint trigger meeting_search_refresh_agenda_items
  after insert or update or delete on public.agenda_items
  deferrable initially deferred
  for each row execute function public.queue_meeting_search_refresh();

create constraint trigger meeting_search_refresh_motions
  after insert or update or delete on public.agenda_item_motions
  deferrable initially deferred
  for each row execute function public.queue_meeting_search_refresh();

create constraint trigger meeting_search_refresh_documents
  after insert or update or delete on public.meeting_documents
  deferrable initially deferred
  for each row execute function public.queue_meeting_search_refresh();

create constraint trigger meeting_search_refresh_summaries
  after insert or update or delete on public.summaries
  deferrable initially deferred
  for each row execute function public.queue_meeting_search_refresh();

create constraint trigger meeting_search_refresh_meeting_title
  after update of title on public.meetings
  deferrable initially deferred
  for each row execute function public.queue_meeting_search_refresh();

revoke all on function public.refresh_meeting_search_index(uuid) from public, anon, authenticated;
grant execute on function public.refresh_meeting_search_index(uuid) to service_role;
revoke all on function public.queue_meeting_search_refresh() from public, anon, authenticated;
revoke all on function public.search_query_terms(tsquery, boolean) from public, anon, authenticated;
grant execute on function public.search_query_terms(tsquery, boolean) to service_role;
revoke all on function public.search_concat_bounded(tsvector[]) from public, anon, authenticated;
grant execute on function public.search_concat_bounded(tsvector[]) to service_role;

-- Backfill every meeting.
select public.refresh_meeting_search_index(m.id) from public.meetings as m;

-- The per-row GIN indexes from 20261221000000_deep_search stay: the RPC uses
-- them to confirm AND, phrase and NOT matches row by row.

-- ── 3. Search RPC: match and rank per meeting, detail only for the page ─────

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
  pos_q tsquery;
  neg_q tsquery;
  prefilter_q tsquery;
  needs_row_check boolean;
  page_ids uuid[];
  page_scores real[];
  page_total bigint;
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
  pos_q := public.search_query_terms(q, false);
  neg_q := public.search_query_terms(q, true);
  if pos_q is null then
    return; -- nothing to look for: the query only excludes words
  end if;

  -- Matching a meeting's concatenated vectors can differ from matching its
  -- rows one at a time. Without exclusions or phrases, concatenation can only
  -- add matches, so the query itself is a safe prefilter. Exclusions could
  -- hide a meeting whose excluded word is in another row, and phrases depend
  -- on positions, which collapse at the 16,383 limit in a long aggregate.
  -- With exclusions, prefilter on any positive term; with phrases, on all of
  -- their words (each phrase operator becomes AND, which ignores positions).
  -- Single terms and OR-only queries match identically, so only AND, phrase
  -- and NOT queries need the per-row check.
  -- A query an empty row satisfies (an OR branch that is only an exclusion,
  -- e.g. 'budget OR -athletics') can match rows with no positive term, so no
  -- aggregate prefilter is safe: check every row (null prefilter).
  prefilter_q := case
    when ''::tsvector @@ q then null
    when q::text ~ '!' then pos_q
    when q::text ~ '<' then pg_catalog.regexp_replace(q::text, '<(-|[0-9]+)>', '&', 'g')::tsquery
    else q
  end;
  needs_row_check := q::text ~ '[&!<]';

  p_limit := least(greatest(coalesce(p_limit, 9), 1), 50);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  -- Phase 1: rank meetings (at most one row each) and pick the page. Kept in
  -- arrays: PostgREST runs this STABLE function in a read-only transaction.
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
  -- Which sources match each meeting. Title/transcript and summary vectors
  -- are single rows, so they are exact. The per-meeting aggregate vectors are
  -- a GIN prefilter: AND, phrase and NOT queries can match an aggregate
  -- differently from its rows, so for those a meeting that only matches via
  -- aggregates is confirmed below against its own rows.
  -- A source whose aggregate omitted rows (complete = false) cannot rule a
  -- meeting out, so such meetings go to the row check for that source.
  matched as (
    select m.id as mid, 1 as src, true as hit from public.meetings as m
    where (p_sources is null or 'meeting' = any (p_sources)) and m.search_vector @@ q
    union all
    select s.meeting_id, 2, true from public.summaries as s
    where (p_sources is null or 'summary' = any (p_sources)) and s.search_vector @@ q
    union all
    select x.meeting_id, 3, x.agenda_complete
    from public.meeting_search_index as x
    where (p_sources is null or 'agenda_item' = any (p_sources))
      and (prefilter_q is null or not x.agenda_complete or x.agenda_vector @@ prefilter_q)
    union all
    select x.meeting_id, 4, x.motion_complete
    from public.meeting_search_index as x
    where (p_sources is null or 'motion' = any (p_sources))
      and (prefilter_q is null or not x.motion_complete or x.motion_vector @@ prefilter_q)
    union all
    select x.meeting_id, 5, x.document_complete
    from public.meeting_search_index as x
    where (p_sources is null or 'document' = any (p_sources))
      and (prefilter_q is null or not x.document_complete or x.document_vector @@ prefilter_q)
  ),
  flagged as (
    select e.id, e.meeting_date,
           bool_or(mt.src <= 2) as exact_hit,
           -- a complete aggregate matching a query with no row check needed
           bool_or(mt.src >= 3 and mt.hit) as aggregate_hit,
           bool_or(mt.src = 3) as agenda_pre,
           bool_or(mt.src = 4) as motion_pre,
           bool_or(mt.src = 5) as document_pre,
           count(*) as n_sources
    from matched as mt
    join eligible as e on e.id = mt.mid
    group by e.id, e.meeting_date
  ),
  candidates as (
    -- Confirm against rows through their GIN indexes; each set is computed
    -- once (hashed) and only for sources that need it.
    select f.id, f.meeting_date, f.n_sources
    from flagged as f
    where f.exact_hit
       or (not needs_row_check and f.aggregate_hit)
       or (f.agenda_pre and f.id in (
             select ai.meeting_id from public.agenda_items as ai
             where ai.search_vector @@ q))
       or (f.motion_pre and f.id in (
             select mo.meeting_id from public.agenda_item_motions as mo
             where not mo.is_superseded and mo.search_vector @@ q))
       or (f.document_pre and f.id in (
             select md.meeting_id from public.meeting_documents as md
             where md.extraction_status = 'extracted' and md.search_vector @@ q))
  ),
  scored as (
    select c.id,
           c.meeting_date,
           (
             -- ts_rank (frequency, weighted by A-D) is ~4x cheaper than
             -- ts_rank_cd here; normalization 32 maps scores onto 0..1.
             coalesce(ts_rank(ix.rank_vector, q, 32), 0)
             + 0.05 * c.n_sources
             -- small recency bonus that fades over about a year
             + 0.05 * exp(-greatest(current_date - c.meeting_date, 0) / 365.0)
           )::real as meeting_score,
           count(*) over () as total
    from candidates as c
    left join public.meeting_search_index as ix on ix.meeting_id = c.id
  ),
  ordered as (
    select sc.id, sc.meeting_score, sc.total,
           row_number() over (
             order by
               case when p_sort = 'date' then 0 else sc.meeting_score end desc,
               sc.meeting_date desc,
               sc.id
           ) as ord
    from scored as sc
  )
  select array_agg(o.id order by o.ord), array_agg(o.meeting_score order by o.ord), max(o.total)
    into page_ids, page_scores, page_total
  from ordered as o
  where o.ord > p_offset and o.ord <= p_offset + p_limit;

  if page_ids is null then
    return;
  end if;

  -- Phase 2: per-row hits, only within the page's meetings. A row is a hit
  -- if it matches the whole query, or (ranked lower) any positive term
  -- without an excluded clause.
  return query
  with page_rows as (
    select u.page_meeting_id, u.page_score, u.ord
    from unnest(page_ids, page_scores) with ordinality as u(page_meeting_id, page_score, ord)
  ),
  row_hits as (
    select m.id as hit_meeting_id, 'meeting'::text as source_type, m.id as source_id,
           null::text as item_order, null::text as url, 'Meeting record'::text as label,
           m.search_vector as vec, 0.6::real as weight
    from public.meetings as m
    where m.id = any (page_ids) and (p_sources is null or 'meeting' = any (p_sources))

    union all

    select s.meeting_id, 'summary', s.id, null, null, 'Summary', s.search_vector, 1.0
    from public.summaries as s
    where s.meeting_id = any (page_ids) and (p_sources is null or 'summary' = any (p_sources))

    union all

    select ai.meeting_id, 'agenda_item', ai.id, ai.item_order, null,
           'Agenda item ' || ai.item_order || ': ' || left(ai.title, 120),
           ai.search_vector, 0.9
    from public.agenda_items as ai
    where ai.meeting_id = any (page_ids) and (p_sources is null or 'agenda_item' = any (p_sources))

    union all

    select mo.meeting_id, 'motion', mo.id, ai.item_order, null,
           'Motion on ' || ai.item_order || ' – ' || mo.outcome
             || case
                  when mo.vote_yes is not null
                    then ' ' || mo.vote_yes || '-' || coalesce(mo.vote_no, 0)
                  else ''
                end,
           mo.search_vector, 0.9
    from public.agenda_item_motions as mo
    join public.agenda_items as ai on ai.id = mo.agenda_item_id
    where mo.meeting_id = any (page_ids)
      and (p_sources is null or 'motion' = any (p_sources))
      and not mo.is_superseded

    union all

    select md.meeting_id, 'document', md.id, ai.item_order, md.source_url,
           'Attachment: ' || left(md.title, 120),
           md.search_vector, 0.5
    from public.meeting_documents as md
    join public.agenda_items as ai on ai.id = md.agenda_item_id
    where md.meeting_id = any (page_ids)
      and (p_sources is null or 'document' = any (p_sources))
      and md.extraction_status = 'extracted'
  ),
  matching as (
    select rh.*,
           (rh.vec @@ q) as full_match,
           case
             when rh.vec @@ q then ts_rank(rh.vec, q, 32) * rh.weight
             else ts_rank(rh.vec, pos_q, 32) * rh.weight * 0.1
           end as rank
    from row_hits as rh
    -- Rows matching the whole query always count. Partial matches (any
    -- positive term) count only without an excluded clause.
    where rh.vec @@ q
       or (rh.vec @@ pos_q and not (neg_q is not null and rh.vec @@ neg_q))
  ),
  ranked_hits as (
    select mh.*,
           row_number() over (
             partition by mh.hit_meeting_id
             order by mh.full_match desc, mh.rank desc, mh.source_id
           ) as hit_rank,
           count(*) filter (where mh.full_match) over (partition by mh.hit_meeting_id) as full_count,
           count(*) over (partition by mh.hit_meeting_id) as any_count
    from matching as mh
  )
  select sp.page_meeting_id,
         sp.page_score,
         coalesce((
           select (case when max(rh.full_count) > 0 then max(rh.full_count) else max(rh.any_count) end)::integer
           from ranked_hits as rh where rh.hit_meeting_id = sp.page_meeting_id
         ), 0),
         page_total,
         coalesce((
           select jsonb_agg(
                    jsonb_build_object(
                      'source_type', top.source_type,
                      'source_id', top.source_id,
                      'label', top.label,
                      'item_order', top.item_order,
                      'url', top.url,
                      'snippet', public.search_snippet(
                        case top.source_type
                          when 'meeting' then (
                            -- Not truncated: meetings.search_vector indexes the
                            -- whole transcript, and search_snippet scans window
                            -- by window, stopping at the first match.
                            select coalesce(x.title, '') || E'\n' || coalesce(x.transcript_text, '')
                            from public.meetings as x where x.id = top.source_id
                          )
                          when 'summary' then (
                            -- Topics are indexed with the summary text, so show them too.
                            select x.summary_text
                              || coalesce(E'\nTopics: ' || nullif(array_to_string(x.topics, ', '), ''), '')
                            from public.summaries as x where x.id = top.source_id
                          )
                          when 'agenda_item' then (
                            select x.title || E'\n' || x.recommended_action || E'\n' || left(x.body_markdown, 200000)
                            from public.agenda_items as x where x.id = top.source_id
                          )
                          when 'motion' then (
                            -- Mover and seconder are indexed, so show them too:
                            -- normalized text drops the "Motion by" line.
                            select x.normalized_motion_text
                              || coalesce(E'\nMoved by ' || x.mover, '')
                              || coalesce(E'\nSeconded by ' || x.seconder, '')
                            from public.agenda_item_motions as x where x.id = top.source_id
                          )
                          when 'document' then (
                            -- Title first, matching the indexed vector, so a
                            -- title-only match still yields a highlighted snippet.
                            select x.title || E'\n' || left(coalesce(x.extracted_markdown, ''), 200000)
                            from public.meeting_documents as x where x.id = top.source_id
                          )
                        end,
                        q,
                        headline_opts
                      )
                    )
                    order by top.hit_rank
                  )
           from ranked_hits as top
           where top.hit_meeting_id = sp.page_meeting_id
             and top.hit_rank <= 3
         ), '[]'::jsonb)
  from page_rows as sp
  order by sp.ord;
end;
$$;
