import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { NextRequest } from 'next/server'
import { makeChain } from '@/tests/helpers/supabase-chain'

const { getUser, from } = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser } }),
  createAdminClient: () => ({ from }),
}))

import { PATCH } from '@/app/api/account/digest/route'
import { PATCH as patchProfile } from '@/app/api/account/profile/route'
import { POST } from '@/app/api/digest/subscribe/route'

const user = { id: '11111111-1111-4111-8111-111111111111', email: 'user@example.com' }

function request(body: Record<string, unknown>, method = 'PATCH') {
  return new NextRequest('http://localhost/api/account/digest', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  getUser.mockResolvedValue({ data: { user }, error: null })
})

describe('digest preferences', () => {
  it.each(['loudoun', null])('saves %s independently without reactivating the digest', async (districtId) => {
    const chain = makeChain({ data: { id: 'subscriber' }, error: null })
    from.mockReturnValue(chain)

    expect((await PATCH(request({ districtId }))).status).toBe(200)
    expect(chain.update).toHaveBeenCalledWith({ district_id: districtId })
    expect(chain.eq).toHaveBeenCalledWith('user_id', user.id)
    expect(chain.eq).toHaveBeenCalledWith('email', user.email)
  })

  it('rejects invalid or anonymous changes to account preferences', async () => {
    expect((await PATCH(request({ districtId: 'invalid' }))).status).toBe(400)
    getUser.mockResolvedValue({ data: { user: null }, error: null })
    expect((await PATCH(request({ districtId: 'loudoun' }))).status).toBe(401)
    expect(from).not.toHaveBeenCalled()
  })

  it('keeps the saved digest selection when the preferred county changes', async () => {
    const chain = makeChain({ data: null, error: null })
    from.mockReturnValue(chain)
    expect((await patchProfile(request({ preferredDistrictId: 'arlington' }))).status).toBe(200)
    expect(from).toHaveBeenCalledExactlyOnceWith('user_profiles')
  })

  it('allows an account subscriber to keep the default or choose a district', async () => {
    const chain = makeChain({ data: null, error: null })
    from.mockReturnValue(chain)
    expect((await POST(request({ email: user.email }, 'POST'))).status).toBe(200)
    expect(chain.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: user.id, district_id: null }), expect.anything())
    expect((await POST(request({ email: user.email, districtId: 'loudoun' }, 'POST'))).status).toBe(200)
    expect(chain.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: user.id, district_id: 'loudoun' }), expect.anything())
  })

  it('prevents anonymous subscribers from changing an account digest', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null })
    expect((await POST(request({ email: user.email, userId: user.id, districtId: 'loudoun' }, 'POST'))).status).toBe(403)
    expect(from).not.toHaveBeenCalled()
    const chain = makeChain({ data: null, error: null })
    chain.is = vi.fn().mockReturnValue(chain)
    from.mockReturnValue(chain)
    expect((await POST(request({ email: user.email, districtId: 'loudoun' }, 'POST'))).status).toBe(200)
    expect(chain.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: null, district_id: 'loudoun' }), { onConflict: 'email', ignoreDuplicates: true })
    expect(chain.is).toHaveBeenCalledWith('user_id', null)
  })
})
