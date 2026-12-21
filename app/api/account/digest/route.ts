import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { getAuthenticatedUser } from '@/lib/account-profile'
import { isSchoolDistrictId } from '@/lib/school-districts'

const schema = z.object({
  districtId: z.string().refine(isSchoolDistrictId, 'Invalid district ID').nullable(),
}).strict()

export async function PATCH(request: NextRequest) {
  const user = await getAuthenticatedUser(await createClient())
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const result = schema.safeParse(await request.json().catch(() => null))
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const { data, error } = await createAdminClient()
    .from('digest_subscribers')
    .update({ district_id: result.data.districtId })
    .eq('user_id', user.id)
    .eq('email', user.email ?? '')
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('digest preference update failed:', error)
    return NextResponse.json({ error: 'Failed to update digest preference' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Digest subscription not found' }, { status: 404 })

  return NextResponse.json({ districtId: result.data.districtId })
}
