import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { MeetingWithSummary, SearchResultMeeting } from '@/types'
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/lib/constants'
import type { SchoolDistrictId } from '@/lib/school-districts'
import {
  getActiveTopicIdsForSlugs,
  getApprovedTopicsByMeetingIds,
} from '@/lib/data/topics'
import { normalizeSearchHits, type SearchSort, type SearchSourceType } from '@/lib/search-snippet'

type DBClient = SupabaseClient<Database>

// List queries omit transcript_text to keep payloads small.
const MEETING_LIST_SELECT = `
  id,
  title,
  body,
  district_id,
  meeting_date,
  source,
  source_url,
  status,
  created_at,
  updated_at,
  summary:summaries(
    id,
    meeting_id,
    summary_text,
    key_decisions,
    action_items,
    topics,
    published,
    created_at
  )
` as const

function flattenSummary(
  row: Record<string, unknown>,
  approvedTopics: MeetingWithSummary['approvedTopics'] = []
): MeetingWithSummary {
  const summaryArr = row.summary as unknown[]
  return { ...row, summary: summaryArr?.[0] ?? null, approvedTopics } as MeetingWithSummary
}

export function dedupeMeetingsBySourceUrl<T extends { source?: string | null; source_url?: string | null }>(
  meetings: T[]
): T[] {
  const seen = new Set<string>()

  return meetings.filter((meeting) => {
    if (!meeting.source_url) return true

    const key = `${meeting.source ?? ''}|${meeting.source_url}`
    if (seen.has(key)) return false

    seen.add(key)
    return true
  })
}

export interface MeetingListOptions {
  page?: number
  pageSize?: number
  body?: string
  statusFilter?: string | string[]
  districtId?: SchoolDistrictId
  topicSlugs?: string[]
  dateFrom?: string
  dateTo?: string
}

export interface MeetingListResult {
  meetings: MeetingWithSummary[]
  count: number
  page: number
  pageSize: number
  totalPages: number
}

export async function getMeetingList(
  supabase: DBClient,
  options: MeetingListOptions = {}
): Promise<MeetingListResult> {
  const page = Math.max(1, options.page ?? 1)
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, options.pageSize ?? DEFAULT_PAGE_SIZE))
  const topicIds = await getActiveTopicIdsForSlugs(supabase, options.topicSlugs ?? [])

  if (topicIds?.length === 0) {
    return { meetings: [], count: 0, page, pageSize, totalPages: 0 }
  }

  // Filter by topic with an inner join on meeting_topics so the database does
  // the matching. Sending the matching meeting ids instead puts one id per
  // meeting in the request URL, which fails once a topic covers enough meetings.
  // The empty embed returns no columns; it only drops meetings with no match.
  const select = topicIds
    ? `${MEETING_LIST_SELECT}, topic_filter:meeting_topics!inner()`
    : MEETING_LIST_SELECT

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query = (supabase as any)
    .from('meetings')
    .select(select, { count: 'exact' })
    .order('meeting_date', { ascending: false })

  if (options.body) {
    query = query.eq('body', options.body)
  }
  if (options.districtId) {
    query = query.eq('district_id', options.districtId)
  }
  if (options.statusFilter) {
    if (Array.isArray(options.statusFilter)) {
      query = query.in('status', options.statusFilter)
    } else {
      query = query.eq('status', options.statusFilter)
    }
  }
  if (topicIds) {
    query = query.in('topic_filter.topic_id', topicIds)
  }
  if (options.dateFrom) {
    query = query.gte('meeting_date', options.dateFrom)
  }
  if (options.dateTo) {
    query = query.lte('meeting_date', options.dateTo)
  }

  const from = (page - 1) * pageSize
  query = query.range(from, from + pageSize - 1)

  const { data, error, count } = await query
  if (error) throw error
  const rows = dedupeMeetingsBySourceUrl(data ?? []) as Record<string, unknown>[]
  const topicsByMeeting = await getApprovedTopicsByMeetingIds(
    supabase,
    rows.map((row) => row.id as string)
  )

  return {
    meetings: rows.map((row) => flattenSummary(row, topicsByMeeting.get(row.id as string) ?? [])),
    count: count ?? 0,
    page,
    pageSize,
    totalPages: Math.ceil((count ?? 0) / pageSize),
  }
}

export interface SearchOptions {
  query: string
  page?: number
  pageSize?: number
  body?: string
  districtId?: SchoolDistrictId
  topicSlugs?: string[]
  sources?: SearchSourceType[]
  sort?: SearchSort
}

export interface SearchResult {
  meetings: SearchResultMeeting[]
  count: number
  page: number
  pageSize: number
  totalPages: number
}

/**
 * Ranked full-text search across meeting titles and transcripts, summaries,
 * agenda items, official motions and extracted attachments. Ranking,
 * filtering, pagination and highlighting happen in the
 * search_meeting_content RPC; this hydrates the page of meetings it returns.
 */
export async function searchMeetings(
  supabase: DBClient,
  options: SearchOptions
): Promise<SearchResult> {
  const page = Math.max(1, options.page ?? 1)
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, options.pageSize ?? DEFAULT_PAGE_SIZE))
  const empty: SearchResult = { meetings: [], count: 0, page, pageSize, totalPages: 0 }

  const topicIds = await getActiveTopicIdsForSlugs(supabase, options.topicSlugs ?? [])
  if (topicIds?.length === 0) return empty

  const runSearch = (limit: number, offset: number) =>
    supabase.rpc('search_meeting_content', {
      p_query: options.query,
      p_district_id: options.districtId ?? null,
      p_body: options.body ?? null,
      p_topic_ids: topicIds,
      p_sources: options.sources ?? null,
      p_sort: options.sort ?? 'relevance',
      p_limit: limit,
      p_offset: offset,
    })

  const { data: hitRows, error: searchError } = await runSearch(pageSize, (page - 1) * pageSize)
  if (searchError) throw searchError

  const ranked = hitRows ?? []
  if (ranked.length === 0) {
    if (page === 1) return empty

    // Past the last page the RPC returns no rows, and with them no total.
    // Probe the first row so pagination metadata stays correct.
    const { data: probe, error: probeError } = await runSearch(1, 0)
    if (probeError) throw probeError
    const total = Number(probe?.[0]?.total_count ?? 0)
    return { ...empty, count: total, totalPages: Math.ceil(total / pageSize) }
  }
  const count = Number(ranked[0].total_count)

  const ids = ranked.map((row) => row.meeting_id)
  const { data, error } = await supabase
    .from('meetings')
    .select(MEETING_LIST_SELECT)
    .in('id', ids)
  if (error) throw error

  const rowsById = new Map(
    ((data ?? []) as Record<string, unknown>[]).map((row) => [row.id as string, row])
  )
  const topicsByMeeting = await getApprovedTopicsByMeetingIds(supabase, ids)

  // Keep the RPC's ranking order.
  const meetings: SearchResultMeeting[] = []
  for (const hitRow of ranked) {
    const row = rowsById.get(hitRow.meeting_id)
    if (!row) continue
    meetings.push({
      ...flattenSummary(row, topicsByMeeting.get(hitRow.meeting_id) ?? []),
      score: hitRow.score,
      hitCount: hitRow.hit_count,
      hits: normalizeSearchHits(hitRow.hits),
    })
  }

  return {
    meetings,
    count,
    page,
    pageSize,
    totalPages: Math.ceil(count / pageSize),
  }
}

export async function getMeetingById(
  supabase: DBClient,
  id: string
): Promise<MeetingWithSummary | null> {
  const { data: meeting, error: meetingError } = await supabase
    .from('meetings')
    .select('*')
    .eq('id', id)
    .single()

  if (meetingError) {
    if (meetingError.code === 'PGRST116') return null
    throw meetingError
  }
  if (!meeting) return null

  const { data: summaries } = await supabase
    .from('summaries')
    .select('*')
    .eq('meeting_id', id)
    .limit(1)

  const topicsByMeeting = await getApprovedTopicsByMeetingIds(supabase, [id])

  return Object.assign({}, meeting, {
    summary: summaries?.[0] ?? null,
    approvedTopics: topicsByMeeting.get(id) ?? [],
  }) as MeetingWithSummary
}
