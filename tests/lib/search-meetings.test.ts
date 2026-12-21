import { describe, expect, it, vi } from 'vite-plus/test'
import { searchMeetings } from '@/lib/data/meetings'
import { makeChain } from '@/tests/helpers/supabase-chain'

const M1 = '11111111-1111-4111-8111-111111111111'
const M2 = '22222222-2222-4222-8222-222222222222'

function meetingRow(id: string, title: string) {
  return {
    id,
    title,
    body: 'FCPS School Board',
    district_id: 'fairfax',
    meeting_date: '2026-11-01',
    source: 'boarddocs',
    source_url: `https://go.boarddocs.com/${id}`,
    status: 'summarized',
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    summary: [{ id: `s-${id}`, meeting_id: id, summary_text: 'Summary', key_decisions: [], action_items: [], topics: [], published: true, created_at: '' }],
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeClient(rpcRows: unknown[] | null, tables: Record<string, unknown[]> = {}): any {
  return {
    rpc: vi.fn().mockResolvedValue({ data: rpcRows, error: null }),
    from: vi.fn((table: string) => makeChain({ data: tables[table] ?? [], error: null })),
  }
}

describe('searchMeetings', () => {
  it('calls the ranking RPC with filters and pagination', async () => {
    const client = makeClient([])
    await searchMeetings(client, {
      query: 'bus contract',
      page: 3,
      pageSize: 9,
      body: 'FCPS School Board',
      districtId: 'fairfax',
      sources: ['motion', 'document'],
      sort: 'date',
    })

    expect(client.rpc).toHaveBeenCalledWith('search_meeting_content', {
      p_query: 'bus contract',
      p_district_id: 'fairfax',
      p_body: 'FCPS School Board',
      p_topic_ids: null,
      p_sources: ['motion', 'document'],
      p_sort: 'date',
      p_limit: 9,
      p_offset: 18,
    })
  })

  it('keeps RPC rank order and attaches parsed hits', async () => {
    const client = makeClient(
      [
        { meeting_id: M2, score: 0.9, hit_count: 4, total_count: 12, hits: [
          { source_type: 'agenda_item', source_id: 'a1', label: 'Agenda item 7.04: Budget', item_order: '7.04', url: null, snippet: 'FY27 <mark>Budget</mark>' },
        ] },
        { meeting_id: M1, score: 0.2, hit_count: 1, total_count: 12, hits: [] },
      ],
      // The hydration query returns rows in arbitrary (date) order.
      { meetings: [meetingRow(M1, 'Older'), meetingRow(M2, 'Best')], meeting_topics: [] }
    )

    const result = await searchMeetings(client, { query: 'budget', pageSize: 2 })

    expect(result.meetings.map((meeting) => meeting.id)).toEqual([M2, M1])
    expect(result.count).toBe(12)
    expect(result.totalPages).toBe(6)
    expect(result.meetings[0].hitCount).toBe(4)
    expect(result.meetings[0].hits[0].segments).toEqual([
      { text: 'FY27 ', highlight: false },
      { text: 'Budget', highlight: true },
    ])
    expect(result.meetings[0].summary?.summary_text).toBe('Summary')
  })

  it('returns nothing without calling the RPC when no requested topic exists', async () => {
    const client = makeClient([], { topics: [] })
    const result = await searchMeetings(client, { query: 'budget', topicSlugs: ['no-such-topic'] })

    expect(result).toMatchObject({ meetings: [], count: 0, totalPages: 0 })
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('passes resolved topic ids to the RPC', async () => {
    const client = makeClient([], { topics: [{ id: 'topic-1' }] })
    await searchMeetings(client, { query: 'budget', topicSlugs: ['budget'] })

    expect(client.rpc.mock.calls[0][1].p_topic_ids).toEqual(['topic-1'])
  })

  it('keeps the total count when the requested page is past the end', async () => {
    const client = makeClient([])
    client.rpc
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({
        data: [{ meeting_id: M1, score: 1, hit_count: 1, total_count: 12, hits: [] }],
        error: null,
      })

    const result = await searchMeetings(client, { query: 'budget', page: 9, pageSize: 5 })

    expect(result).toMatchObject({ meetings: [], count: 12, totalPages: 3, page: 9 })
    expect(client.rpc).toHaveBeenLastCalledWith(
      'search_meeting_content',
      expect.objectContaining({ p_limit: 1, p_offset: 0 })
    )
  })

  it('does not probe for a total when the first page is empty', async () => {
    const client = makeClient([])
    const result = await searchMeetings(client, { query: 'zzz' })

    expect(result).toMatchObject({ meetings: [], count: 0, totalPages: 0 })
    expect(client.rpc).toHaveBeenCalledTimes(1)
  })

  it('surfaces errors from the out-of-range count probe', async () => {
    const client = makeClient([])
    client.rpc
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: null, error: new Error('probe failed') })

    await expect(searchMeetings(client, { query: 'budget', page: 4 })).rejects.toThrow('probe failed')
  })

  it('surfaces RPC errors', async () => {
    const client = makeClient(null)
    client.rpc.mockResolvedValue({ data: null, error: new Error('boom') })
    await expect(searchMeetings(client, { query: 'budget' })).rejects.toThrow('boom')
  })
})
