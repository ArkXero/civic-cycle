import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { NextRequest } from 'next/server'
import { ACTIVE_SCHOOL_DISTRICTS } from '@/lib/school-districts'
import { makeChain } from '@/tests/helpers/supabase-chain'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/data/meetings', () => ({ getMeetingList: vi.fn(), searchMeetings: vi.fn() }))

import { GET as getMeetings } from '@/app/api/meetings/route'
import { GET as search } from '@/app/api/search/route'
import { createClient } from '@/lib/supabase/server'
import { getMeetingList, searchMeetings } from '@/lib/data/meetings'

const profile = makeChain({ data: { email: 'user@example.com', preferred_district_id: 'fairfax' }, error: null })
const client = {
  auth: { getUser: vi.fn() },
  from: vi.fn().mockReturnValue(profile),
}

const empty = { meetings: [], count: 0, page: 1, pageSize: 10, totalPages: 0 }

const endpoints = [
  { name: 'meetings', handler: getMeetings, query: vi.mocked(getMeetingList) },
  { name: 'search', handler: search, query: vi.mocked(searchMeetings) },
]

describe.each(endpoints)('$name district filters', ({ name, handler, query }) => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(createClient).mockResolvedValue(client as never)
    client.auth.getUser.mockResolvedValue({ data: { user: { id: 'user' } }, error: null })
    query.mockResolvedValue(empty)
  })

  function request(params: Record<string, string> = {}) {
    return new NextRequest(`http://localhost/api/${name}?${new URLSearchParams({ q: 'budget', ...params })}`)
  }

  it.each(ACTIVE_SCHOOL_DISTRICTS)('uses the selected $uiLabel board instead of the saved preference', async (district) => {
    expect((await handler(request({ body: district.boardBodyLabel }))).status).toBe(200)
    expect(query).toHaveBeenCalledWith(client, expect.objectContaining({
      districtId: district.id,
      body: district.boardBodyLabel,
    }))
  })

  it('uses the selected board when the URL has an older district parameter', async () => {
    await handler(request({ districtId: 'fairfax', body: 'Loudoun County School Board' }))
    expect(query).toHaveBeenCalledWith(client, expect.objectContaining({ districtId: 'loudoun' }))
  })

  it('allows anonymous visitors to select another board', async () => {
    client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
    await handler(request({ body: 'Arlington School Board' }))
    expect(query).toHaveBeenCalledWith(client, expect.objectContaining({ districtId: 'arlington' }))
  })

  it('uses the explicit district when no school board is selected', async () => {
    await handler(request({ districtId: 'prince-william' }))
    expect(query).toHaveBeenCalledWith(client, expect.objectContaining({ districtId: 'prince-william' }))
  })

  it('defaults to the saved district for an unscoped request', async () => {
    profile.maybeSingle.mockResolvedValueOnce({
      data: { email: 'user@example.com', preferred_district_id: 'loudoun' },
      error: null,
    })
    await handler(request())
    expect(query).toHaveBeenCalledWith(client, expect.objectContaining({ districtId: 'loudoun' }))
  })
})
