import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const migration = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261221000000_deep_search.sql'),
  'utf8'
)

describe('deep search migration', () => {
  it('adds GIN-indexed search vectors to agenda items, attachments and motions', () => {
    for (const table of ['agenda_items', 'meeting_documents', 'agenda_item_motions']) {
      expect(migration).toMatch(
        new RegExp(`alter table public\\.${table}\\s+add column if not exists search_vector tsvector\\s+generated always as`)
      )
      expect(migration).toMatch(new RegExp(`on public\\.${table} using gin \\(search_vector\\)`))
    }
  })

  it('uses an explicit regconfig so generated columns stay immutable', () => {
    expect(migration).not.toMatch(/to_tsvector\('english'/)
    expect(migration).toContain("'pg_catalog.english'::regconfig")
  })

  it('truncates large text before building tsvectors', () => {
    expect(migration).toContain("left(coalesce(extracted_markdown, ''), 200000)")
    expect(migration).toContain("left(coalesce(body_markdown, ''), 200000)")
    // The meeting vector covers the full transcript, so its snippet input must too.
    expect(migration).toContain("select coalesce(x.title, '') || E'\\n' || coalesce(x.transcript_text, '')")
    expect(migration).not.toContain('left(coalesce(x.transcript_text')
  })

  it('exposes the RPC safely: definer rights, pinned search_path, published summaries only', () => {
    expect(migration).toContain('create or replace function public.search_meeting_content(')
    expect(migration).toMatch(/security definer\s+set search_path = ''/)
    expect(migration).toContain("where m.status = 'summarized'")
    expect(migration).toMatch(/and s\.published/)
    expect(migration).toContain('websearch_to_tsquery')
    expect(migration).toContain('not mo.is_superseded')
    expect(migration).toContain("md.extraction_status = 'extracted'")
    // Attachment snippets include the title, which is part of the indexed vector.
    expect(migration).toContain("select x.title || E'\\n' || left(coalesce(x.extracted_markdown, ''), 200000)")
  })

  it('bounds page size and grants execute only to API roles', () => {
    expect(migration).toContain('p_limit := least(greatest(coalesce(p_limit, 9), 1), 50);')
    expect(migration).toMatch(/revoke all on function public\.search_meeting_content\([^)]*\)\s+from public;/)
    expect(migration).toMatch(
      /grant execute on function public\.search_meeting_content\([^)]*\)\s+to anon, authenticated, service_role;/
    )
  })

  it('builds snippets through a private helper that windows long text', () => {
    expect(migration).toContain('create or replace function public.search_snippet(')
    expect(migration).toContain("'snippet', public.search_snippet(")
    // Falls back to a window with any positive term, highlighted with an OR query.
    expect(migration).toContain('chosen := coalesce(chosen, first_any, left(p_text, p_window));')
    expect(migration).toContain("ts_headline('pg_catalog.english'::regconfig, chosen, any_term, p_options)")
    expect(migration).toMatch(
      /revoke all on function public\.search_snippet\([^)]*\)\s+from public, anon, authenticated;/
    )
  })

  it('shows every indexed field in snippets', () => {
    expect(migration).toContain("coalesce(E'\\nTopics: ' || nullif(array_to_string(x.topics, ', '), ''), '')")
    expect(migration).toContain("coalesce(E'\\nMoved by ' || x.mover, '')")
    expect(migration).toContain("coalesce(E'\\nSeconded by ' || x.seconder, '')")
  })

  it('does not open direct table access to the deep-search sources', () => {
    expect(migration).not.toMatch(/create policy/i)
    expect(migration).not.toMatch(/grant select on/i)
  })
})
