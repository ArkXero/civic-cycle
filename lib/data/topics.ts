import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { Topic } from '@/types'

type DBClient = SupabaseClient<Database>

export interface TopicWithCount extends Topic {
  meetingCount: number
  children: TopicWithCount[]
}

export function normalizeTopicSlugs(values: string[]) {
  return [...new Set(values.map((value) => value.trim().toLowerCase()))]
    .filter((value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))
    .slice(0, 20)
}

export async function getApprovedTopicHierarchy(supabase: DBClient): Promise<TopicWithCount[]> {
  // Count meetings per topic in the database. meeting_topics has one row per
  // (meeting, topic), so its row count is the number of meetings. Fetching the
  // rows to count them here would stop at the API's row limit (1,000 by default)
  // and undercount once there are more assignments than that.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: topics, error: topicError } = await (supabase as any)
    .from('topics')
    .select('*, meeting_topics(count)')
    .eq('active', true)
    .order('display_name')

  if (topicError) throw topicError

  const nodes = new Map<string, TopicWithCount>()
  for (const row of (topics ?? []) as (Topic & { meeting_topics?: { count: number }[] })[]) {
    const { meeting_topics: counts, ...topic } = row
    nodes.set(topic.id, {
      ...topic,
      meetingCount: counts?.[0]?.count ?? 0,
      children: [],
    })
  }

  const roots: TopicWithCount[] = []
  for (const node of nodes.values()) {
    const parent = node.parent_id ? nodes.get(node.parent_id) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  }

  return roots
}

/** Resolve topic slugs to active topic ids. Returns null when no slugs were given. */
export async function getActiveTopicIdsForSlugs(supabase: DBClient, rawSlugs: string[]) {
  const slugs = normalizeTopicSlugs(rawSlugs)
  if (slugs.length === 0) return null

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('topics')
    .select('id')
    .in('slug', slugs)
    .eq('active', true)

  if (error) throw error
  return ((data ?? []) as { id: string }[]).map((row) => row.id)
}

export async function getApprovedTopicsByMeetingIds(supabase: DBClient, meetingIds: string[]) {
  const result = new Map<string, Topic[]>()
  if (meetingIds.length === 0) return result

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('meeting_topics')
    .select('meeting_id, topic:topics!inner(*)')
    .in('meeting_id', meetingIds)
    .order('generated_at', { ascending: false })
  if (error) throw error

  for (const row of data ?? []) {
    const topic = Array.isArray(row.topic) ? row.topic[0] : row.topic
    if (!topic) continue
    const topics = result.get(row.meeting_id) ?? []
    topics.push(topic as Topic)
    result.set(row.meeting_id, topics)
  }

  for (const topics of result.values()) {
    topics.sort((a, b) => a.display_name.localeCompare(b.display_name))
  }
  return result
}
