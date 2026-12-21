import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { SchoolDistrictId } from '@/lib/school-districts'
import { buildSuggestionIndex, suggest, type Suggestion, type SuggestionIndex, type SuggestionSource } from '@/lib/search-suggest'

/** Rebuild a district's phrase index at most this often. */
const INDEX_TTL_MS = 60 * 60 * 1000
const PAGE_SIZE = 1000

interface CachedIndex {
  index: SuggestionIndex
  builtAt: number
}

const cache = new Map<SchoolDistrictId, CachedIndex>()
const building = new Map<SchoolDistrictId, Promise<SuggestionIndex>>()

/**
 * The index is shared by every visitor, so it is built with a plain anonymous
 * client rather than the request's cookie client: it can only ever contain
 * what anyone could already read (published summaries), never what one
 * signed-in user happens to be allowed to see.
 */
function publicClient() {
  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

/** One source per meeting: its summary's topic list (curated) and summary prose. */
async function loadSources(districtId: SchoolDistrictId): Promise<SuggestionSource[]> {
  const supabase = publicClient()
  const sources: SuggestionSource[] = []

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('summaries')
      .select('meeting_id, topics, summary_text, meetings!inner(district_id)')
      .eq('published', true)
      .eq('meetings.district_id', districtId)
      .order('meeting_id')
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error

    for (const row of data ?? []) {
      sources.push({
        phrases: Array.isArray(row.topics) ? row.topics.filter((topic): topic is string => typeof topic === 'string') : [],
        text: typeof row.summary_text === 'string' ? [row.summary_text] : [],
      })
    }
    if (!data || data.length < PAGE_SIZE) break
  }
  return sources
}

function rebuild(districtId: SchoolDistrictId): Promise<SuggestionIndex> {
  const pending = building.get(districtId)
  if (pending) return pending

  const promise = loadSources(districtId)
    .then((sources) => {
      const index = buildSuggestionIndex(sources)
      cache.set(districtId, { index, builtAt: Date.now() })
      return index
    })
    .finally(() => building.delete(districtId))
  building.set(districtId, promise)
  return promise
}

/**
 * The district's phrase index. A stale index is served while a fresh one
 * builds in the background, so only the very first request waits.
 */
async function getIndex(districtId: SchoolDistrictId): Promise<SuggestionIndex> {
  const cached = cache.get(districtId)
  if (!cached) return rebuild(districtId)
  if (Date.now() - cached.builtAt > INDEX_TTL_MS) {
    rebuild(districtId).catch((error) => console.error('Rebuilding search suggestions failed:', error))
  }
  return cached.index
}

export async function getSearchSuggestions(
  districtId: SchoolDistrictId,
  query: string,
  limit?: number
): Promise<Suggestion[]> {
  return suggest(await getIndex(districtId), query, limit)
}
