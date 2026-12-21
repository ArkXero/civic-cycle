import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { getAuthenticatedUser } from '@/lib/account-profile'
import { DEFAULT_SCHOOL_DISTRICT_ID, isSchoolDistrictId } from '@/lib/school-districts'

const schema = z
  .object({
    email: z.string().email(),
    userId: z.string().uuid().optional(),
    districtId: z.string().refine(isSchoolDistrictId).optional(),
  })
  .strict()

export async function POST(request: NextRequest) {
  const result = schema.safeParse(await request.json().catch(() => null))
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const { email, userId, districtId } = result.data
  const user = await getAuthenticatedUser(await createClient())
  const owner = user?.email?.toLowerCase() === email.toLowerCase() ? user : null
  if (userId && owner?.id !== userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const supabase = createAdminClient()
  const subscriberDistrictId = districtId ?? (owner ? null : DEFAULT_SCHOOL_DISTRICT_ID)
  const { error } = await supabase.from('digest_subscribers').upsert(
    { email: owner?.email ?? email, user_id: owner?.id ?? null, district_id: subscriberDistrictId, active: true },
    { onConflict: 'email', ignoreDuplicates: !owner }
  )

  if (error) {
    console.error('digest subscribe error:', error)
    return NextResponse.json({ error: 'Failed to subscribe' }, { status: 500 })
  }

  if (!owner) {
    // Public signups can update anonymous subscriptions but cannot change an account's preferences.
    const { error: updateError } = await supabase.from('digest_subscribers')
      .update({ district_id: subscriberDistrictId, active: true })
      .eq('email', email)
      .is('user_id', null)
    if (updateError) {
      console.error('digest subscribe error:', updateError)
      return NextResponse.json({ error: 'Failed to subscribe' }, { status: 500 })
    }
  }

  return NextResponse.json({ message: 'Subscribed' })
}
