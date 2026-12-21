import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { NextRequest } from 'next/server'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/account-profile', () => ({ getPreferredDistrictId: vi.fn() }))
vi.mock('@/lib/data/meetings', () => ({ searchMeetings: vi.fn() }))

import { GET } from '@/app/api/search/route'
import { createClient } from '@/lib/supabase/server'
import { getPreferredDistrictId } from '@/lib/account-profile'
import { searchMeetings } from '@/lib/data/meetings'

const mockedSearch = vi.mocked(searchMeetings)

function request(query: string) {
  return new NextRequest(`http://localhost/api/search?${query}`)
}

describe('GET /api/search', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(createClient).mockResolvedValue({} as never)
    vi.mocked(getPreferredDistrictId).mockResolvedValue('fairfax')
    mockedSearch.mockResolvedValue({ meetings: [], count: 0, page: 1, pageSize: 10, totalPages: 0 })
  })

  it('rejects missing and overlong queries', async () => {
    expect((await GET(request(''))).status).toBe(400)
    expect((await GET(request('q=%20%20'))).status).toBe(400)
    expect((await GET(request(`q=${'a'.repeat(201)}`))).status).toBe(400)
    expect(mockedSearch).not.toHaveBeenCalled()
  })

  it('passes sort, sources, topics and body through to the search', async () => {
    const response = await GET(
      request('q=%22bus+contract%22+-athletics&sort=date&source=motion&source=document,bogus&topic=transportation&body=FCPS+School+Board&page=2')
    )

    expect(response.status).toBe(200)
    expect(mockedSearch).toHaveBeenCalledWith({}, {
      query: '"bus contract" -athletics',
      page: 2,
      pageSize: 10,
      body: 'FCPS School Board',
      districtId: 'fairfax',
      topicSlugs: ['transportation'],
      sources: ['motion', 'document'],
      sort: 'date',
    })
  })

  it('falls back to safe defaults for junk params', async () => {
    await GET(request('q=budget&page=abc&pageSize=-4&sort=evil'))

    expect(mockedSearch.mock.calls[0][1]).toMatchObject({
      page: 1,
      pageSize: 1,
      sort: 'relevance',
      sources: undefined,
      topicSlugs: [],
    })
  })

  it('returns hits with each result', async () => {
    mockedSearch.mockResolvedValue({
      meetings: [{ id: 'm1', hits: [{ sourceType: 'motion' }], score: 0.5, hitCount: 1 }] as never,
      count: 1, page: 1, pageSize: 10, totalPages: 1,
    })
    const body = await (await GET(request('q=budget'))).json()
    expect(body.data[0].hits[0].sourceType).toBe('motion')
    expect(body.count).toBe(1)
  })

  it('returns 500 without leaking errors', async () => {
    mockedSearch.mockRejectedValue(new Error('secret db detail'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await GET(request('q=budget'))
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('secret')
  })
})
