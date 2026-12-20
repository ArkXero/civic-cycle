import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { AgendaItemMotion } from '@/types'
import type { SchoolDistrictId } from '@/lib/school-districts'
import { dedupeMeetingsBySourceUrl } from '@/lib/data/meetings'

type DatabaseClient = SupabaseClient<Database>

/**
 * Variant spellings seen in BoardDocs roll calls, keyed by the normalized variant
 * and mapped to the canonical name. Applied after normalizeMemberName strips roles.
 */
export const MEMBER_NAME_ALIASES: Record<string, string> = {}

// "Kyle McDaniel - Vice Chair" → name "Kyle McDaniel", role "Vice Chair".
// Requires whitespace around the dash so hyphenated surnames stay intact.
const ROLE_SUFFIX = /^(.+?)\s+[-–—]\s+(.+)$/

export function normalizeMemberName(raw: string): { name: string; role: string | null } {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  const match = collapsed.match(ROLE_SUFFIX)
  const base = (match ? match[1] : collapsed).replace(/\.+$/, '').trim()
  const role = match ? match[2].replace(/\.+$/, '').trim() || null : null
  return { name: MEMBER_NAME_ALIASES[base] ?? base, role }
}

/** "Marcia St John-Cunning" → "marcia-st-john-cunning" */
export function memberSlug(name: string) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export type VoteCast = 'yes' | 'no' | 'abstain'

export interface MemberVote {
  motionId: string
  meetingId: string
  meetingDate: string
  meetingTitle: string
  agendaItemOrder: string
  agendaItemTitle: string
  motionType: AgendaItemMotion['motion_type']
  motionText: string
  outcome: AgendaItemMotion['outcome']
  voteYes: number | null
  voteNo: number | null
  voteAbstain: number | null
  cast: VoteCast
  /** Voted no on a motion that passed, or yes on one that failed. */
  dissent: boolean
}

export interface MemberRecord {
  slug: string
  name: string
  role: string | null
  /** Newest meeting first, then agenda order. */
  votes: MemberVote[]
  yesCount: number
  noCount: number
  abstainCount: number
  dissentCount: number
  movedCount: number
  secondedCount: number
  lastMeetingDate: string | null
}

export type MemberMotionRow = Pick<
  AgendaItemMotion,
  | 'id'
  | 'meeting_id'
  | 'agenda_item_id'
  | 'source_ordinal'
  | 'motion_type'
  | 'normalized_motion_text'
  | 'is_superseded'
  | 'outcome'
  | 'vote_yes'
  | 'vote_no'
  | 'vote_abstain'
  | 'mover'
  | 'seconder'
  | 'roll_call_yes'
  | 'roll_call_no'
  | 'roll_call_abstain'
> & {
  meeting_title: string
  meeting_date: string
  agenda_item_order: string
  agenda_item_title: string
}

export function isDissent(cast: VoteCast, outcome: AgendaItemMotion['outcome']) {
  return (cast === 'no' && outcome === 'passed') || (cast === 'yes' && outcome === 'failed')
}

function compareAgendaOrder(left: string, right: string) {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
}

interface OrderedVote {
  vote: MemberVote
  ordinal: number
}

function compareVotes(left: OrderedVote, right: OrderedVote) {
  return (
    right.vote.meetingDate.localeCompare(left.vote.meetingDate) ||
    left.vote.meetingId.localeCompare(right.vote.meetingId) ||
    compareAgendaOrder(left.vote.agendaItemOrder, right.vote.agendaItemOrder) ||
    left.ordinal - right.ordinal
  )
}

/**
 * Turn motion rows (already joined with meeting and agenda item) into one record per
 * board member, keyed by slug. Superseded motions are skipped so a replaced original
 * isn't counted alongside its amended version. Movers and seconders only count toward
 * members who appear in at least one roll call.
 */
export function buildMemberRecords(rows: MemberMotionRow[]): Map<string, MemberRecord> {
  const records = new Map<string, MemberRecord>()
  const votesBySlug = new Map<string, OrderedVote[]>()
  const roleBySlug = new Map<string, { date: string; role: string | null }>()
  const operative = rows.filter((row) => !row.is_superseded)

  for (const row of operative) {
    const casts: Array<[VoteCast, string[]]> = [
      ['yes', row.roll_call_yes ?? []],
      ['no', row.roll_call_no ?? []],
      ['abstain', row.roll_call_abstain ?? []],
    ]
    for (const [cast, names] of casts) {
      for (const raw of names) {
        const { name, role } = normalizeMemberName(raw)
        const slug = memberSlug(name)
        if (!slug) continue

        let record = records.get(slug)
        if (!record) {
          record = {
            slug,
            name,
            role: null,
            votes: [],
            yesCount: 0,
            noCount: 0,
            abstainCount: 0,
            dissentCount: 0,
            movedCount: 0,
            secondedCount: 0,
            lastMeetingDate: null,
          }
          records.set(slug, record)
          votesBySlug.set(slug, [])
        }

        const dissent = isDissent(cast, row.outcome)
        votesBySlug.get(slug)!.push({
          ordinal: row.source_ordinal,
          vote: {
            motionId: row.id,
            meetingId: row.meeting_id,
            meetingDate: row.meeting_date,
            meetingTitle: row.meeting_title,
            agendaItemOrder: row.agenda_item_order,
            agendaItemTitle: row.agenda_item_title,
            motionType: row.motion_type,
            motionText: row.normalized_motion_text,
            outcome: row.outcome,
            voteYes: row.vote_yes,
            voteNo: row.vote_no,
            voteAbstain: row.vote_abstain,
            cast,
            dissent,
          },
        })

        if (cast === 'yes') record.yesCount += 1
        else if (cast === 'no') record.noCount += 1
        else record.abstainCount += 1
        if (dissent) record.dissentCount += 1

        const latest = roleBySlug.get(slug)
        if (!latest || row.meeting_date >= latest.date) {
          roleBySlug.set(slug, { date: row.meeting_date, role })
        }
      }
    }
  }

  for (const row of operative) {
    for (const [raw, field] of [
      [row.mover, 'movedCount'],
      [row.seconder, 'secondedCount'],
    ] as const) {
      if (!raw) continue
      const record = records.get(memberSlug(normalizeMemberName(raw).name))
      if (record) record[field] += 1
    }
  }

  for (const [slug, record] of records) {
    record.votes = votesBySlug.get(slug)!.sort(compareVotes).map(({ vote }) => vote)
    record.lastMeetingDate = record.votes[0]?.meetingDate ?? null
    record.role = roleBySlug.get(slug)?.role ?? null
  }

  return records
}

/** Members sorted for the roster: most recent activity first, then by name. */
export function sortMembersForRoster(records: Iterable<MemberRecord>): MemberRecord[] {
  return [...records].sort(
    (left, right) =>
      (right.lastMeetingDate ?? '').localeCompare(left.lastMeetingDate ?? '') ||
      left.name.localeCompare(right.name)
  )
}

const PAGE_SIZE = 1000
// Keeps `.in('id', …)` URLs well under PostgREST/gateway length limits.
const ID_CHUNK = 100

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}

/** Page through a query past PostgREST's default row cap. Order by a unique column. */
async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) return rows
  }
}

async function fetchByIdChunks<T>(
  ids: string[],
  query: (ids: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const results = await Promise.all(chunk(ids, ID_CHUNK).map(query))
  return results.flatMap(({ data, error }) => {
    if (error) throw error
    return data ?? []
  })
}

const MOTION_COLUMNS =
  'id, meeting_id, agenda_item_id, source_ordinal, motion_type, normalized_motion_text, is_superseded, outcome, vote_yes, vote_no, vote_abstain, mover, seconder, roll_call_yes, roll_call_no, roll_call_abstain'

function hasRollCall(motion: Pick<AgendaItemMotion, 'roll_call_yes' | 'roll_call_no' | 'roll_call_abstain'>) {
  return motion.roll_call_yes.length + motion.roll_call_no.length + motion.roll_call_abstain.length > 0
}

/**
 * Every board member's voting record for a district, built from stored roll calls.
 * agenda_item_motions is service-role only, so pass createAdminClient(). Read-only.
 *
 * Starts from motions rather than meetings: a district can have thousands of meetings
 * but only the imported ones carry motions. agenda_item_motions has no district
 * column, so the district filter is applied when fetching those motions' meetings.
 */
export async function getBoardMemberRecords(
  admin: DatabaseClient,
  districtId: SchoolDistrictId
): Promise<Map<string, MemberRecord>> {
  const allMotions = await fetchAllPages((from, to) =>
    admin.from('agenda_item_motions').select(MOTION_COLUMNS).range(from, to).order('id')
  )
  const rollCallMotions = allMotions.filter((motion) => !motion.is_superseded && hasRollCall(motion))
  if (rollCallMotions.length === 0) return new Map()

  const meetingRows = await fetchByIdChunks(
    [...new Set(rollCallMotions.map((motion) => motion.meeting_id))],
    (ids) =>
      admin
        .from('meetings')
        .select('id, title, meeting_date, source, source_url')
        .eq('district_id', districtId)
        .in('id', ids)
  )
  // Newest first so dedupe keeps a stable copy when a source URL was imported twice.
  meetingRows.sort(
    (left, right) => right.meeting_date.localeCompare(left.meeting_date) || left.id.localeCompare(right.id)
  )
  const meetingById = new Map(dedupeMeetingsBySourceUrl(meetingRows).map((meeting) => [meeting.id, meeting]))
  const motions = rollCallMotions.filter((motion) => meetingById.has(motion.meeting_id))
  if (motions.length === 0) return new Map()

  const agendaItems = await fetchByIdChunks(
    [...new Set(motions.map((motion) => motion.agenda_item_id))],
    (ids) => admin.from('agenda_items').select('id, item_order, title').in('id', ids)
  )
  const agendaById = new Map(agendaItems.map((item) => [item.id, item]))

  return buildMemberRecords(
    motions.map((motion) => {
      const meeting = meetingById.get(motion.meeting_id)!
      const agendaItem = agendaById.get(motion.agenda_item_id)
      return {
        ...motion,
        meeting_title: meeting.title,
        meeting_date: meeting.meeting_date,
        agenda_item_order: agendaItem?.item_order ?? '',
        agenda_item_title: agendaItem?.title ?? 'Agenda item',
      }
    })
  )
}
