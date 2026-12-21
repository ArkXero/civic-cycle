import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const migration = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261221120000_meeting_search_index.sql'),
  'utf8'
)

describe('meeting search index migration', () => {
  it('keeps the index private to the definer RPC', () => {
    expect(migration).toContain('create table public.meeting_search_index (')
    expect(migration).toContain('alter table public.meeting_search_index enable row level security;')
    expect(migration).toContain(
      'revoke all on table public.meeting_search_index from public, anon, authenticated;'
    )
    expect(migration).not.toMatch(/create policy/i)
  })

  it('GIN-indexes each per-meeting source vector used for matching', () => {
    for (const column of ['agenda_vector', 'motion_vector', 'document_vector']) {
      expect(migration).toMatch(new RegExp(`using gin \\(${column}\\)`))
    }
  })

  it('refreshes through deferred constraint triggers on every source table', () => {
    for (const table of ['agenda_items', 'agenda_item_motions', 'meeting_documents', 'summaries']) {
      expect(migration).toMatch(
        new RegExp(
          `after insert or update or delete on public\\.${table}\\s+deferrable initially deferred\\s+for each row`
        )
      )
    }
    expect(migration).toMatch(/after update of title on public\.meetings\s+deferrable initially deferred/)
    // One rebuild per meeting per trigger flush.
    expect(migration).toContain('and refreshed_xid = pg_current_xact_id()')
    expect(migration).toContain('and refreshed_stmt = statement_timestamp()')
  })

  it('stays under the tsvector size limit instead of failing writes', () => {
    expect(migration).toContain('exception when program_limit_exceeded then')
    expect(migration).toContain('vec := vec || strip(part);')
    // Sources with omitted rows are flagged and checked row by row instead.
    expect(migration).toContain('complete := false;')
    for (const source of ['agenda', 'motion', 'document']) {
      expect(migration).toContain(`${source}_complete boolean not null default true`)
      expect(migration).toContain(`not x.${source}_complete or x.${source}_vector @@ prefilter_q`)
    }
  })

  it('backfills existing meetings and keeps the per-row GIN indexes for row checks', () => {
    expect(migration).toContain('select public.refresh_meeting_search_index(m.id) from public.meetings as m;')
    expect(migration).not.toMatch(/drop index/i)
  })

  it('confirms AND, phrase and NOT matches against individual rows', () => {
    expect(migration).toContain("needs_row_check := q::text ~ '[&!<]';")
    for (const table of ['agenda_items as ai', 'agenda_item_motions as mo', 'meeting_documents as md']) {
      expect(migration).toContain(`from public.${table}`)
    }
  })

  it('serializes refreshes of a meeting before reading its rows', () => {
    const refresh = migration.slice(
      migration.indexOf('create or replace function public.refresh_meeting_search_index(')
    )
    const lock = refresh.indexOf('pg_advisory_xact_lock(')
    expect(lock).toBeGreaterThan(-1)
    expect(lock).toBeLessThan(refresh.indexOf('from public.agenda_items'))
  })

  it('keeps the search RPC read-only and cheap to rank', () => {
    const rpc = migration.slice(migration.indexOf('create or replace function public.search_meeting_content('))
    expect(rpc).toMatch(/stable\s+security definer\s+set search_path = ''/)
    // PostgREST runs STABLE functions in read-only transactions: no temp tables.
    expect(rpc).not.toMatch(/create temp/i)
    expect(rpc).not.toMatch(/\binsert into\b/i)
    expect(rpc).not.toMatch(/\bts_rank_cd\(/)
    expect(rpc).toContain('where o.ord > p_offset and o.ord <= p_offset + p_limit;')
  })

  it('does not expose internal helpers to API roles', () => {
    for (const fn of [
      'refresh_meeting_search_index(uuid)',
      'queue_meeting_search_refresh()',
      'search_query_terms(tsquery, boolean)',
      'search_concat_bounded(tsvector[])',
    ]) {
      expect(migration).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`)
    }
  })
})
