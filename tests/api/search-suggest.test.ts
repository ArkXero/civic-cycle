import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { NextRequest } from 'next/server'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/account-profile', () => ({ getPreferredDistrictId: vi.fn() }))
vi.mock('@/lib/data/search-suggestions', () => ({ getSearchSuggestions: vi.fn() }))

import { GET } from '@/app/api/search/suggest/route'
import { createClient } from '@/lib/supabase/server'
import { getPreferredDistrictId } from '@/lib/account-profile'
import { getSearchSuggestions } from '@/lib/data/search-suggestions'

const mockedSuggest = vi.mocked(getSearchSuggestions)

function request(query: string) {
  return new NextRequest(`http://localhost/api/search/suggest?${query}`)
}

describe('GET /api/search/suggest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(createClient).mockResolvedValue({} as never)
    vi.mocked(getPreferredDistrictId).mockResolvedValue('fairfax')
    mockedSuggest.mockResolvedValue([{ text: 'bell schedule', matchLength: 3 }])
  })

  it('returns suggestions for the preferred district', async () => {
    const response = await GET(request('q=bel&districtId=fairfax'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ suggestions: [{ text: 'bell schedule', matchLength: 3 }] })
    expect(getPreferredDistrictId).toHaveBeenCalledWith({}, 'fairfax')
    expect(mockedSuggest).toHaveBeenCalledWith('fairfax', 'bel', 6)
  })

  it('clamps the limit', async () => {
    await GET(request('q=bel&limit=500'))
    expect(mockedSuggest).toHaveBeenCalledWith('fairfax', 'bel', 10)
  })

  it('returns no suggestions for queries under two characters', async () => {
    const response = await GET(request('q=b'))
    expect(await response.json()).toEqual({ suggestions: [] })
    expect(mockedSuggest).not.toHaveBeenCalled()
  })

  it('rejects overlong queries', async () => {
    expect((await GET(request(`q=${'a'.repeat(101)}`))).status).toBe(400)
    expect(mockedSuggest).not.toHaveBeenCalled()
  })

  it('returns 500 when building suggestions fails', async () => {
    mockedSuggest.mockRejectedValue(new Error('database down'))
    const response = await GET(request('q=bel'))
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({ error: 'Internal server error' })
  })
})
