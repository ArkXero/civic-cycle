begin;
select plan(38);

-- Fixtures: A matches "budget" in an agenda title and motion; B only deep in an
-- attachment; C is summarized but unpublished; D is still pending.
insert into public.meetings (id, title, body, meeting_date, status, source_url) values
  ('d5000000-0000-4000-8000-00000000000a', 'Deep Search Regular Meeting', 'FCPS School Board', '2026-11-01', 'summarized', 'https://example.test/ds-a'),
  ('d5000000-0000-4000-8000-00000000000b', 'Deep Search Work Session', 'FCPS School Board', '2026-12-01', 'summarized', 'https://example.test/ds-b'),
  ('d5000000-0000-4000-8000-00000000000c', 'Deep Search Unpublished', 'FCPS School Board', '2026-12-05', 'summarized', 'https://example.test/ds-c'),
  ('d5000000-0000-4000-8000-00000000000d', 'Deep Search Pending', 'FCPS School Board', '2026-12-06', 'pending', 'https://example.test/ds-d');

insert into public.summaries (meeting_id, summary_text, published) values
  ('d5000000-0000-4000-8000-00000000000a', 'The board discussed bell schedules.', true),
  ('d5000000-0000-4000-8000-00000000000b', 'Facilities update.', true),
  ('d5000000-0000-4000-8000-00000000000c', 'Hidden.', false);

insert into public.agenda_items (id, meeting_id, external_id, item_order, title, body_markdown) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-00000000000a', 'ds-a1', '7.04', 'Zyxquorp Budget Adoption', 'Adopt the zyxquorp budget for bus routes.'),
  ('d5000000-0000-4000-8000-0000000000b1', 'd5000000-0000-4000-8000-00000000000b', 'ds-b1', '3.01', 'Facilities', 'Roof repair'),
  ('d5000000-0000-4000-8000-0000000000c1', 'd5000000-0000-4000-8000-00000000000c', 'ds-c1', '1.01', 'Hidden item', 'x'),
  ('d5000000-0000-4000-8000-0000000000d1', 'd5000000-0000-4000-8000-00000000000d', 'ds-d1', '1.01', 'Zyxquorp pending item', 'x');

insert into public.meeting_documents (meeting_id, agenda_item_id, external_file_id, title, source_url, extracted_markdown, extraction_status) values
  ('d5000000-0000-4000-8000-00000000000b', 'd5000000-0000-4000-8000-0000000000b1', 'ds-file-b',
   'Roof Qwvplex Report.pdf', 'https://go.boarddocs.com/va/fcps/Board.nsf/pfiles/x/$file/roof.pdf',
   repeat('lorem ipsum ', 2000) || ' capital zyxquorp reserve', 'extracted'),
  ('d5000000-0000-4000-8000-00000000000c', 'd5000000-0000-4000-8000-0000000000c1', 'ds-file-c',
   'Hidden.pdf', 'https://go.boarddocs.com/va/fcps/Board.nsf/pfiles/x/$file/hidden.pdf',
   'secret zyxquorp numbers', 'extracted'),
  -- Two query terms far apart, neither in the first window.
  ('d5000000-0000-4000-8000-00000000000b', 'd5000000-0000-4000-8000-0000000000b1', 'ds-file-b2',
   'Appendix.pdf', 'https://go.boarddocs.com/va/fcps/Board.nsf/pfiles/x/$file/appendix.pdf',
   repeat('filler words here ', 400) || ' alphaterm ' || repeat('more filler text ', 400) || ' betaterm', 'extracted');

insert into public.agenda_item_motions (
  meeting_id, agenda_item_id, source_ordinal, content_hash, raw_html, raw_motion_text,
  normalized_motion_text, motion_type, outcome, vote_yes, vote_no, parser_version
) values (
  'd5000000-0000-4000-8000-00000000000a', 'd5000000-0000-4000-8000-0000000000a1', 0,
  repeat('a', 64), '<p>m</p>', 'Motion to adopt the zyxquorp budget',
  'Motion to adopt the zyxquorp budget', 'main', 'passed', 10, 2, 'test'
);
update public.summaries set topics = array['Snorvex Planning']
 where meeting_id = 'd5000000-0000-4000-8000-00000000000b';
update public.meetings set transcript_text = repeat('opening remarks ', 13000) || ' lateterm closing'
 where id = 'd5000000-0000-4000-8000-00000000000a';
update public.agenda_item_motions set mover = 'Ms. Plorvane', seconder = 'Mr. Quintaro'
 where agenda_item_id = 'd5000000-0000-4000-8000-0000000000a1';

-- Meeting E: two agenda items whose words must not combine across rows.
insert into public.meetings (id, title, body, meeting_date, status, source_url) values
  ('d5000000-0000-4000-8000-00000000000e', 'Deep Search Row Semantics', 'FCPS School Board', '2026-10-01', 'summarized', 'https://example.test/ds-e');
insert into public.summaries (meeting_id, summary_text, published) values
  ('d5000000-0000-4000-8000-00000000000e', 'Routine business.', true);
insert into public.agenda_items (id, meeting_id, external_id, item_order, title, body_markdown) values
  ('d5000000-0000-4000-8000-0000000000e1', 'd5000000-0000-4000-8000-00000000000e', 'ds-e1', '1.01', 'Plinkor Grant', 'plinkor grant review closing words'),
  ('d5000000-0000-4000-8000-0000000000e2', 'd5000000-0000-4000-8000-00000000000e', 'ds-e2', '1.02', 'Athletics Fields', 'athletics plinkor athletics'),
  -- 17,000 distinct words: later items' positions collapse in the meeting aggregate.
  ('d5000000-0000-4000-8000-0000000000e3', 'd5000000-0000-4000-8000-00000000000e', 'ds-e3', '1.03', 'Long Report', (select string_agg('filler' || g, ' ') from generate_series(1, 17000) as g)),
  ('d5000000-0000-4000-8000-0000000000e4', 'd5000000-0000-4000-8000-00000000000e', 'ds-e4', '1.04', 'Late Item', 'the vorpel quandish proposal');

-- Meeting F: agenda items too large to fit in one aggregate vector; the last
-- large item, which carries a unique word, is omitted from the aggregate.
insert into public.meetings (id, title, body, meeting_date, status, source_url) values
  ('d5000000-0000-4000-8000-00000000000f', 'Deep Search Overflow', 'FCPS School Board', '2026-09-01', 'summarized', 'https://example.test/ds-f');
insert into public.summaries (meeting_id, summary_text, published) values
  ('d5000000-0000-4000-8000-00000000000f', 'Routine business.', true);
insert into public.agenda_items (meeting_id, external_id, item_order, title, body_markdown)
select 'd5000000-0000-4000-8000-00000000000f', 'ds-f-' || i, '1.0' || i, 'Bulk ' || i,
       case when i = 6 then 'quillborne ' else '' end
         || (select string_agg(md5((g + i * 7000)::text), ' ') from generate_series(1, 7000) as g)
from generate_series(1, 6) as i;

-- The search index is rebuilt by deferred triggers, which fire at commit.
-- This test rolls back, so flush them explicitly (also exercises the triggers).
set constraints all immediate;

select ok(
  has_function_privilege('anon', 'public.search_meeting_content(text,text,text,uuid[],text[],text,integer,integer)', 'execute'),
  'anon can execute search_meeting_content'
);
select ok(
  not has_table_privilege('anon', 'public.meeting_documents', 'select'),
  'anon still cannot read attachments directly'
);

select is(
  (select count(*)::int from public.search_meeting_content('zyxquorp')),
  2,
  'only published, summarized meetings are returned'
);
select ok(
  not exists (
    select 1 from public.search_meeting_content('zyxquorp')
    where meeting_id in ('d5000000-0000-4000-8000-00000000000c', 'd5000000-0000-4000-8000-00000000000d')
  ),
  'unpublished and pending meetings never leak through agenda or attachment hits'
);
select is(
  (select meeting_id from public.search_meeting_content('zyxquorp') limit 1),
  'd5000000-0000-4000-8000-00000000000a'::uuid,
  'an agenda/motion match ranks above an attachment-only match'
);
select is(
  (select meeting_id from public.search_meeting_content('zyxquorp', p_sort => 'date') limit 1),
  'd5000000-0000-4000-8000-00000000000b'::uuid,
  'date sort puts the newest meeting first'
);
select is(
  (select total_count from public.search_meeting_content('zyxquorp', p_limit => 1) limit 1),
  2::bigint,
  'total_count reflects all matches, not just the page'
);
select is(
  (select hit_count from public.search_meeting_content('zyxquorp') where meeting_id = 'd5000000-0000-4000-8000-00000000000a'),
  2,
  'agenda item and motion both count as hits'
);
select ok(
  (select hits->0->>'snippet' like '%<mark>%' from public.search_meeting_content('zyxquorp') limit 1),
  'snippets highlight matches'
);
select ok(
  (
    select hits->0->>'snippet' like '%<mark>zyxquorp</mark>%'
    from public.search_meeting_content('zyxquorp')
    where meeting_id = 'd5000000-0000-4000-8000-00000000000b'
  ),
  'a match deep inside a long attachment is still highlighted'
);
select ok(
  (select hits->0->>'snippet' like '%<mark>Qwvplex</mark>%' from public.search_meeting_content('qwvplex')),
  'an attachment matched only by its title shows the title match in its snippet'
);
select ok(
  (select hits->0->>'snippet' like '%<mark>alphaterm</mark>%' from public.search_meeting_content('alphaterm betaterm')),
  'query terms far apart in a long attachment still yield a highlighted snippet'
);
select ok(
  (
    select bool_or(hit->>'snippet' like '%<mark>lateterm</mark>%')
    from public.search_meeting_content('lateterm', p_sources => array['meeting']),
         jsonb_array_elements(hits) as hit
  ),
  'a transcript match past 200,000 characters is still highlighted'
);
select ok(
  (select hits->0->>'snippet' like '%<mark>Snorvex</mark>%'
     from public.search_meeting_content('snorvex', p_sources => array['summary'])),
  'a summary matched only by a topic label shows the topic in its snippet'
);
select ok(
  (select hits->0->>'snippet' like '%<mark>Plorvane</mark>%' from public.search_meeting_content('plorvane')),
  'a motion matched only by its mover shows the name in its snippet'
);
select is(
  (select array_agg(meeting_id) from public.search_meeting_content('zyxquorp', p_sources => array['document'])),
  array['d5000000-0000-4000-8000-00000000000b'::uuid],
  'source filter limits matching to attachments'
);
select is(
  (select count(*)::int from public.search_meeting_content('"zyxquorp budget" -adopt')),
  0,
  'websearch syntax supports phrases and exclusions'
);
select is(
  (select count(*)::int from public.search_meeting_content('the and of')),
  0,
  'stop-word-only queries return nothing'
);

-- ── Meeting search index ─────────────────────────────────────────────────────
select ok(
  not has_table_privilege('anon', 'public.meeting_search_index', 'select'),
  'anon cannot read the meeting search index directly'
);

insert into public.agenda_items (id, meeting_id, external_id, item_order, title)
values ('d5000000-0000-4000-8000-0000000000a2', 'd5000000-0000-4000-8000-00000000000a', 'ds-a2', '7.05', 'Freshterm Item');
set constraints all immediate;
select is(
  (select array_agg(meeting_id) from public.search_meeting_content('freshterm')),
  array['d5000000-0000-4000-8000-00000000000a'::uuid],
  'a later write in the same transaction is picked up by the next trigger flush'
);

delete from public.agenda_items where id = 'd5000000-0000-4000-8000-0000000000a2';
set constraints all immediate;
select is(
  (select count(*)::int from public.search_meeting_content('freshterm')),
  0,
  'deleting the only matching row removes the meeting from results'
);

-- Every BoardDocs refresh rewrites the meeting title; the trigger must not read
-- meeting_id on public.meetings, which has no such column.
update public.meetings set title = 'Deep Search Glimmerfrost Meeting'
where id = 'd5000000-0000-4000-8000-00000000000a';
select lives_ok(
  'set constraints all immediate',
  'updating a meeting title runs the search refresh trigger without error'
);
select is(
  (select array_agg(meeting_id) from public.search_meeting_content('glimmerfrost')),
  array['d5000000-0000-4000-8000-00000000000a'::uuid],
  'a renamed meeting is found by its new title'
);

select is(
  public.search_query_terms(websearch_to_tsquery('english', 'budget -"bus contract"'))::text,
  '''budget''',
  'positive terms exclude lexemes inside a negated phrase'
);
select is(
  public.search_query_terms(websearch_to_tsquery('english', 'budget -"bus contract"'), true)::text,
  '''bus'' <-> ''contract''',
  'a negated phrase stays a phrase, so only the phrase is excluded'
);

select is(
  (select array_agg(meeting_id) from public.search_meeting_content('zyxquorp -"zyxquorp budget"')),
  array['d5000000-0000-4000-8000-00000000000b'::uuid],
  'excluding a phrase drops meetings whose only matches contain it'
);

select ok(
  (
    select bool_or(hit->>'source_type' = 'agenda_item')
    from public.search_meeting_content('zyxquorp -"bus contract"')
      cross join lateral jsonb_array_elements(hits) as hit
    where meeting_id = 'd5000000-0000-4000-8000-00000000000a'
  ),
  'excluding a phrase keeps rows that contain only one of its words'
);
select ok(
  (public.search_concat_bounded(array(
    select to_tsvector('simple', (select string_agg(md5((g + i * 7000)::text), ' ') from generate_series(1, 7000) as g))
    from generate_series(0, 5) as i
  ))).vec @@ to_tsquery('simple', md5('1')),
  'oversized vectors are concatenated without error, keeping the earlier parts searchable'
);

-- Per-row semantics through the meeting index (meeting E).
select ok(
  'd5000000-0000-4000-8000-00000000000e'::uuid in (
    select meeting_id from public.search_meeting_content('plinkor -athletics', p_sources => array['agenda_item'])
  ),
  'an excluded word in one agenda item does not hide a meeting whose other item matches'
);
select ok(
  'd5000000-0000-4000-8000-00000000000e'::uuid not in (
    select meeting_id from public.search_meeting_content('grant athletics', p_sources => array['agenda_item'])
  ),
  'terms in different agenda items do not combine into a match'
);
select ok(
  'd5000000-0000-4000-8000-00000000000e'::uuid not in (
    select meeting_id from public.search_meeting_content('"words athletics"', p_sources => array['agenda_item'])
  ),
  'a phrase does not match across the boundary between two agenda items'
);
select ok(
  (
    select bool_or(hit->>'source_id' = 'd5000000-0000-4000-8000-0000000000e2')
    from public.search_meeting_content('plinkor or grant -athletics', p_sources => array['agenda_item'])
      cross join lateral jsonb_array_elements(hits) as hit
    where meeting_id = 'd5000000-0000-4000-8000-00000000000e'
  ),
  'a row matching an OR branch is a hit even if it contains a word excluded from another branch'
);
select is(
  (select count(*)::int from public.search_meeting_content('-athletics')),
  0,
  'a query that only excludes words returns nothing'
);

select ok(
  'd5000000-0000-4000-8000-00000000000e'::uuid in (
    select meeting_id from public.search_meeting_content('"vorpel quandish"', p_sources => array['agenda_item'])
  ),
  'a phrase in an item after the aggregate position limit is still found'
);

select ok(
  'd5000000-0000-4000-8000-00000000000e'::uuid in (
    select meeting_id from public.search_meeting_content('zzqnope or -athletics', p_sources => array['agenda_item'])
  ),
  'an OR branch that only excludes a word matches rows without any positive term'
);

select is(
  (select agenda_complete from public.meeting_search_index where meeting_id = 'd5000000-0000-4000-8000-00000000000f'),
  false,
  'an agenda aggregate that had to omit rows is marked incomplete'
);
select ok(
  not (select agenda_vector @@ to_tsquery('english', 'quillborne') from public.meeting_search_index
       where meeting_id = 'd5000000-0000-4000-8000-00000000000f'),
  'the overflow fixture really omits the row with the unique word'
);
select ok(
  'd5000000-0000-4000-8000-00000000000f'::uuid in (select meeting_id from public.search_meeting_content('quillborne')),
  'a word only in a row omitted from the aggregate is still found'
);

select * from finish();
rollback;
