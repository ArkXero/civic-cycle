import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { listMeetings } from '@/lib/boarddocs'
import {
  refreshBoardDocsMeeting,
  boardDocsDate,
  boardDocsResultsGraceDays,
  isFutureBoardDocsMeeting,
  shouldPollBoardDocsResults,
} from '@/lib/boarddocs-refresh'
import { logActivity, ActivityTypes } from '@/lib/activity'
import {
  SCHOOL_DISTRICT_IDS,
  dateInSchoolDistrict,
  getSchoolDistrict,
  isSchoolDistrictId,
  type SchoolDistrictId,
} from '@/lib/school-districts'

export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  const authHeader = request.headers.get('authorization')

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const rawDistrictId = request.nextUrl.searchParams.get('districtId')
  if (rawDistrictId && !isSchoolDistrictId(rawDistrictId)) {
    return NextResponse.json({ error: 'Invalid district ID' }, { status: 400 })
  }
  const districtId = rawDistrictId && isSchoolDistrictId(rawDistrictId) ? rawDistrictId : null

  runImport(districtId).catch((err) => {
    console.error('Unexpected error in background import:', err)
  })

  return NextResponse.json({
    ok: true,
    status: 'started',
    districtId: districtId ?? 'all',
  }, { status: 202 })
}

export async function runImport(targetDistrictId: SchoolDistrictId | null) {
  const adminClient = createAdminClient()
  const districtIds = targetDistrictId ? [targetDistrictId] : [...SCHOOL_DISTRICT_IDS]

  const lookbackDays = Math.max(60, boardDocsResultsGraceDays())

  for (const districtId of districtIds) {
    const district = getSchoolDistrict(districtId)
    const today = dateInSchoolDistrict(district.timeZone)
    // Future agendas must not move the catch-up date past meetings held today.
    const { data: latestMeeting, error: latestMeetingError } = await adminClient
      .from('meetings')
      .select('meeting_date')
      .eq('source', 'boarddocs')
      .eq('district_id', districtId)
      .lte('meeting_date', today)
      .order('meeting_date', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (latestMeetingError) {
      console.error(`Failed to read latest meeting for ${districtId}:`, latestMeetingError.message)
      continue
    }
    const latestMeetingDate = latestMeeting?.meeting_date ?? null
    const oldestEligibleMeeting = new Date(`${today}T00:00:00`)
    oldestEligibleMeeting.setDate(oldestEligibleMeeting.getDate() - lookbackDays)
    const lookbackStart = boardDocsDate(oldestEligibleMeeting)
    const catchUpStart = latestMeetingDate && latestMeetingDate < lookbackStart
      ? latestMeetingDate
      : lookbackStart
    let boardDocsMeetings

    try {
      boardDocsMeetings = await listMeetings(districtId)
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      console.error(`Failed to fetch BoardDocs meeting list for ${districtId}:`, detail)
      continue
    }

    const recentMeetings = boardDocsMeetings
      .filter((m) => boardDocsDate(m.date) >= catchUpStart)
      .sort((a, b) => a.date.getTime() - b.date.getTime())

    let refreshed = 0
    let unchanged = 0
    let awaitingResults = 0
    let refreshFailed = 0
    let skippedOutsideGrace = 0
    const skippedOld = boardDocsMeetings.length - recentMeetings.length

    for (const meeting of recentMeetings) {
      try {
        const isCatchUp = !latestMeetingDate || boardDocsDate(meeting.date) >= latestMeetingDate
        if (
          !isCatchUp &&
          !isFutureBoardDocsMeeting(meeting.date, district.timeZone) &&
          !shouldPollBoardDocsResults(meeting.date, district.timeZone)
        ) {
          skippedOutsideGrace++
          continue
        }

        const result = await refreshBoardDocsMeeting(adminClient, districtId, meeting)
        if (result.status === 'refreshed') refreshed++
        else if (result.status === 'unchanged') unchanged++
        else if (result.status === 'awaiting_results') awaitingResults++
        else refreshFailed++

        logActivity(
          ActivityTypes.MEETING_IMPORTED,
          `BoardDocs ${result.status} for ${district.uiLabel} meeting "${meeting.name}"`,
          {
            meetingId: result.meetingId,
            districtId,
            boarddocsId: meeting.id,
            itemCount: result.itemCount,
            refreshStatus: result.status,
          }
        ).catch(() => {})
        // Do not advance the database's latest date past an unsuccessful import.
        if (result.status === 'refresh_failed') {
          console.error(`Failed to import ${districtId} meeting "${meeting.name}":`, result.error)
          break
        }
      } catch (err) {
        refreshFailed++
        const msg = err instanceof Error ? err.message : 'Unknown error'
        console.error(`Failed to import ${districtId} meeting "${meeting.name}":`, msg)
        break
      }
    }

    console.log(
      `Import complete for ${districtId}: ${refreshed} refreshed, ${unchanged} unchanged, ` +
      `${awaitingResults} awaiting results, ${refreshFailed} failed, ${skippedOutsideGrace} outside grace, ` +
      `${skippedOld} old skipped, ${boardDocsMeetings.length} total`
    )
  }
}
