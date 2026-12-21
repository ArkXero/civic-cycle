import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { parseBoardDocsMotions } from '@/lib/boarddocs'
import {
  MEMBER_NAME_ALIASES,
  buildMemberRecords,
  getBoardMemberRecords,
  memberSlug,
  normalizeMemberName,
  type MemberMotionRow,
} from '@/lib/data/board-members'
import { makeChain } from '../helpers/supabase-chain'

function fixture(name: string) {
  return readFileSync(join(process.cwd(), 'tests/fixtures/boarddocs', name), 'utf8')
}

let ordinal = 0
function row(overrides: Partial<MemberMotionRow> = {}): MemberMotionRow {
  ordinal += 1
  return {
    id: `motion-${ordinal}`,
    meeting_id: 'meeting-1',
    agenda_item_id: 'agenda-1',
    source_ordinal: ordinal,
    motion_type: 'main',
    normalized_motion_text: 'Approve the item',
    is_superseded: false,
    outcome: 'passed',
    vote_yes: 2,
    vote_no: 1,
    vote_abstain: null,
    mover: null,
    seconder: null,
    roll_call_yes: ['Ada Lovelace', 'Grace Hopper'],
    roll_call_no: ['Alan Turing'],
    roll_call_abstain: [],
    meeting_title: 'Regular Meeting',
    meeting_date: '2026-07-16',
    agenda_item_order: '7.04',
    agenda_item_title: '7.04 APPROVE THE ITEM',
    ...overrides,
  }
}

describe('normalizeMemberName', () => {
  afterEach(() => {
    for (const key of Object.keys(MEMBER_NAME_ALIASES)) delete MEMBER_NAME_ALIASES[key]
  })

  it('strips BoardDocs role suffixes and keeps hyphenated surnames', () => {
    expect(normalizeMemberName('Kyle McDaniel - Vice Chair')).toEqual({ name: 'Kyle McDaniel', role: 'Vice Chair' })
    expect(normalizeMemberName('Robyn Lady – Chair')).toEqual({ name: 'Robyn Lady', role: 'Chair' })
    expect(normalizeMemberName('Marcia St John-Cunning')).toEqual({ name: 'Marcia St John-Cunning', role: null })
  })

  it('collapses whitespace and drops trailing periods', () => {
    expect(normalizeMemberName('  Ricardy   J  Anderson. ')).toEqual({ name: 'Ricardy J Anderson', role: null })
  })

  it('applies aliases after normalization', () => {
    MEMBER_NAME_ALIASES['Ricardy Anderson'] = 'Ricardy J Anderson'
    expect(normalizeMemberName('Ricardy Anderson - Chair')).toEqual({ name: 'Ricardy J Anderson', role: 'Chair' })
  })
})

describe('memberSlug', () => {
  it('is lowercase, hyphenated, and stable', () => {
    expect(memberSlug('Marcia St John-Cunning')).toBe('marcia-st-john-cunning')
    expect(memberSlug('Ricardy J Anderson')).toBe('ricardy-j-anderson')
    expect(memberSlug(normalizeMemberName('Kyle McDaniel - Vice Chair').name)).toBe(memberSlug('Kyle McDaniel'))
  })
})

describe('buildMemberRecords', () => {
  it('flags no-on-passed and yes-on-failed as dissent, nothing else', () => {
    const records = buildMemberRecords([
      row({ outcome: 'passed' }),
      row({ outcome: 'failed', roll_call_yes: ['Ada Lovelace'], roll_call_no: ['Alan Turing', 'Grace Hopper'] }),
      row({ outcome: 'postponed', roll_call_yes: ['Ada Lovelace'], roll_call_no: ['Alan Turing'] }),
      row({ outcome: 'passed', roll_call_yes: ['Ada Lovelace'], roll_call_no: [], roll_call_abstain: ['Alan Turing'] }),
    ])

    const turing = records.get('alan-turing')!
    expect(turing.votes.map((vote) => [vote.outcome, vote.cast, vote.dissent])).toEqual([
      ['passed', 'no', true],
      ['failed', 'no', false],
      ['postponed', 'no', false],
      ['passed', 'abstain', false],
    ])
    expect(turing).toMatchObject({ yesCount: 0, noCount: 3, abstainCount: 1, dissentCount: 1 })

    const ada = records.get('ada-lovelace')!
    expect(ada.dissentCount).toBe(1)
    expect(ada.votes.find((vote) => vote.dissent)?.outcome).toBe('failed')
    expect(records.get('grace-hopper')!.dissentCount).toBe(0)
  })

  it('excludes superseded motions', () => {
    const records = buildMemberRecords([
      row({ is_superseded: true, roll_call_no: ['Alan Turing'] }),
      row({ roll_call_no: [], roll_call_yes: ['Alan Turing'] }),
    ])
    expect(records.get('alan-turing')!.votes).toHaveLength(1)
    expect(records.get('alan-turing')!.noCount).toBe(0)
  })

  it('takes the role from the most recent vote and sorts votes newest first', () => {
    const records = buildMemberRecords([
      row({ meeting_id: 'm-new', meeting_date: '2026-09-01', roll_call_yes: ['Kyle McDaniel'] }),
      row({ meeting_id: 'm-old', meeting_date: '2026-06-01', roll_call_yes: ['Kyle McDaniel - Vice Chair'] }),
    ])
    const record = records.get('kyle-mcdaniel')!
    expect(record.role).toBeNull()
    expect(record.lastMeetingDate).toBe('2026-09-01')
    expect(record.votes.map((vote) => vote.meetingId)).toEqual(['m-new', 'm-old'])
  })

  it('counts motions moved and seconded only for members on a roll call', () => {
    const records = buildMemberRecords([
      row({ mover: 'Ada Lovelace - Chair', seconder: 'Student Representative' }),
      row({ mover: 'Ada Lovelace', seconder: 'Alan Turing' }),
    ])
    expect(records.get('ada-lovelace')!.movedCount).toBe(2)
    expect(records.get('alan-turing')!.secondedCount).toBe(1)
    expect(records.has('student-representative')).toBe(false)
  })

  it('produces clean names from a real BoardDocs fixture', () => {
    const parsed = parseBoardDocsMotions(fixture('fairfax-2026-07-16-7.04-motions.html'))
    const records = buildMemberRecords(
      parsed.map((motion, index) =>
        row({
          id: `fixture-${index}`,
          source_ordinal: index,
          outcome: motion.outcome,
          is_superseded: motion.isSuperseded,
          mover: motion.mover,
          seconder: motion.seconder,
          roll_call_yes: motion.rollCallYes,
          roll_call_no: motion.rollCallNo,
          roll_call_abstain: motion.rollCallAbstain,
        })
      )
    )

    const names = [...records.values()].map((record) => record.name)
    expect(names).toContain('Kyle McDaniel')
    expect(names).toContain('Robyn Lady')
    expect(names).toContain('Marcia St John-Cunning')
    expect(names.every((name) => !/\s-\s|Chair$/.test(name))).toBe(true)
    expect(records.get('kyle-mcdaniel')!.role).toBe('Vice Chair')
    expect(records.get('robyn-lady')!.role).toBe('Chair')
  })
})

describe('getBoardMemberRecords', () => {
  type Chain = ReturnType<typeof makeChain>
  const meeting = { id: 'meeting-1', title: 'Regular Meeting', meeting_date: '2026-07-16', source: 'boarddocs', source_url: 'u' }

  // `from(table)` may be called once per page, so a table can supply a queue of chains.
  function adminWith(tables: Record<string, Chain | Chain[]>) {
    const queues = Object.fromEntries(
      Object.entries(tables).map(([table, chains]) => [table, Array.isArray(chains) ? chains : [chains]])
    )
    for (const chain of Object.values(queues).flat()) chain.range = vi.fn().mockReturnValue(chain)
    const from = vi.fn((table: string) => {
      const queue = queues[table]
      return queue.length > 1 ? queue.shift() : queue[0]
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { admin: { from } as any, from }
  }

  it('joins motions, meetings, and agenda items into records', async () => {
    const meetings = makeChain({ data: [meeting], error: null })
    const { admin } = adminWith({
      agenda_item_motions: makeChain({ data: [row({ roll_call_no: ['Alan Turing'] })], error: null }),
      meetings,
      agenda_items: makeChain({ data: [{ id: 'agenda-1', item_order: '7.04', title: 'Approve' }], error: null }),
    })

    const records = await getBoardMemberRecords(admin, 'fairfax')
    const vote = records.get('alan-turing')!.votes[0]
    expect(vote).toMatchObject({ meetingId: 'meeting-1', agendaItemOrder: '7.04', agendaItemTitle: 'Approve', dissent: true })
    expect(meetings.eq).toHaveBeenCalledWith('district_id', 'fairfax')
    expect(meetings.in).toHaveBeenCalledWith('id', ['meeting-1'])
  })

  it("drops motions whose meeting is outside the district", async () => {
    const { admin } = adminWith({
      agenda_item_motions: makeChain({
        data: [row({ meeting_id: 'meeting-1' }), row({ meeting_id: 'other-district', roll_call_yes: ['Someone Else'] })],
        error: null,
      }),
      meetings: makeChain({ data: [meeting], error: null }),
      agenda_items: makeChain({ data: [], error: null }),
    })

    const records = await getBoardMemberRecords(admin, 'fairfax')
    expect(records.has('someone-else')).toBe(false)
    expect(records.get('ada-lovelace')!.votes).toHaveLength(1)
  })

  it('counts a duplicated meeting (same source URL) once', async () => {
    const { admin } = adminWith({
      agenda_item_motions: makeChain({
        data: [row({ meeting_id: 'meeting-1' }), row({ meeting_id: 'meeting-1-copy' })],
        error: null,
      }),
      meetings: makeChain({ data: [meeting, { ...meeting, id: 'meeting-1-copy' }], error: null }),
      agenda_items: makeChain({ data: [], error: null }),
    })

    const records = await getBoardMemberRecords(admin, 'fairfax')
    expect(records.get('ada-lovelace')!.votes).toHaveLength(1)
  })

  it('pages through motions past the 1,000-row cap', async () => {
    const fullPage = Array.from({ length: 1000 }, () => row({ roll_call_yes: [], roll_call_no: [], roll_call_abstain: [] }))
    const firstPage = makeChain({ data: fullPage, error: null })
    const secondPage = makeChain({ data: [row()], error: null })
    const { admin } = adminWith({
      agenda_item_motions: [firstPage, secondPage],
      meetings: makeChain({ data: [meeting], error: null }),
      agenda_items: makeChain({ data: [], error: null }),
    })

    const records = await getBoardMemberRecords(admin, 'fairfax')
    expect(firstPage.range).toHaveBeenCalledWith(0, 999)
    expect(secondPage.range).toHaveBeenCalledWith(1000, 1999)
    expect(records.get('ada-lovelace')!.votes).toHaveLength(1)
  })

  it('throws when the motions query fails', async () => {
    const { admin } = adminWith({
      agenda_item_motions: makeChain({ data: null, error: { message: 'boom' } }),
      meetings: makeChain({ data: [], error: null }),
      agenda_items: makeChain({ data: [], error: null }),
    })
    await expect(getBoardMemberRecords(admin, 'fairfax')).rejects.toEqual({ message: 'boom' })
  })

  it('throws when the meetings query fails', async () => {
    const { admin } = adminWith({
      agenda_item_motions: makeChain({ data: [row()], error: null }),
      meetings: makeChain({ data: null, error: { message: 'meetings down' } }),
      agenda_items: makeChain({ data: [], error: null }),
    })
    await expect(getBoardMemberRecords(admin, 'fairfax')).rejects.toEqual({ message: 'meetings down' })
  })
})
