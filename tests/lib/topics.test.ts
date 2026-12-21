import { describe, expect, it, vi } from 'vite-plus/test'
const { mockAnthropicCreate } = vi.hoisted(() => ({
  mockAnthropicCreate: vi.fn(),
}))
vi.mock('@/lib/anthropic', () => ({
  anthropic: { messages: { create: mockAnthropicCreate } },
}))

import { getApprovedTopicHierarchy, normalizeTopicSlugs } from '@/lib/data/topics'
import { getMeetingList } from '@/lib/data/meetings'
import {
  assignmentReviewStatus,
  classifyMarkdownAgainstTopics,
  rollupTopicAssignments,
  validateTopicAssignments,
} from '@/lib/topic-classification'
import { makeChain } from '@/tests/helpers/supabase-chain'

describe('topic filtering and confidence gates', () => {
  it('normalizes repeated topic params and rejects invalid slugs', () => {
    expect(normalizeTopicSlugs(['Budget', 'budget', '../unsafe', 'school-safety'])).toEqual([
      'budget',
      'school-safety',
    ])
  })

  it('filters meetings by topic in the database instead of sending meeting ids', async () => {
    const topicChain = makeChain({ data: [{ id: 't-budget' }, { id: 't-safety' }], error: null })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const meetingChain: any = Promise.resolve({ data: [], error: null, count: 0 })
    for (const method of ['select', 'order', 'eq', 'in', 'gte', 'lte', 'range']) {
      meetingChain[method] = vi.fn().mockReturnValue(meetingChain)
    }
    const supabase = {
      from: vi.fn((table: string) => (table === 'topics' ? topicChain : meetingChain)),
    }

    await getMeetingList(supabase as never, { topicSlugs: ['budget', 'safety'] })

    expect(topicChain.in).toHaveBeenCalledWith('slug', ['budget', 'safety'])
    expect(meetingChain.select).toHaveBeenCalledWith(
      expect.stringContaining('topic_filter:meeting_topics!inner()'),
      { count: 'exact' }
    )
    // OR semantics: a meeting matches if it has any selected topic.
    expect(meetingChain.in).toHaveBeenCalledWith('topic_filter.topic_id', ['t-budget', 't-safety'])
    expect(meetingChain.in).not.toHaveBeenCalledWith('id', expect.anything())
  })

  it('returns no meetings without querying them when no selected topic is active', async () => {
    const supabase = { from: vi.fn().mockReturnValue(makeChain({ data: [], error: null })) }
    const result = await getMeetingList(supabase as never, { topicSlugs: ['retired-topic'] })
    expect(result).toMatchObject({ meetings: [], count: 0, totalPages: 0 })
    expect(supabase.from).toHaveBeenCalledTimes(1)
    expect(supabase.from).toHaveBeenCalledWith('topics')
  })

  it('counts meetings per topic in the database and nests children', async () => {
    const chain = makeChain({
      data: [
        { id: 't-ops', slug: 'operations', parent_id: null, meeting_topics: [{ count: 1500 }] },
        { id: 't-bus', slug: 'transportation', parent_id: 't-ops', meeting_topics: [{ count: 7 }] },
        { id: 't-new', slug: 'new-topic', parent_id: null, meeting_topics: [] },
      ],
      error: null,
    })
    const supabase = { from: vi.fn().mockReturnValue(chain) }

    const roots = await getApprovedTopicHierarchy(supabase as never)

    expect(supabase.from).toHaveBeenCalledTimes(1)
    expect(chain.select).toHaveBeenCalledWith('*, meeting_topics(count)')
    expect(roots.map((topic) => [topic.slug, topic.meetingCount])).toEqual([
      ['operations', 1500],
      ['new-topic', 0],
    ])
    expect(roots[0].children.map((topic) => [topic.slug, topic.meetingCount])).toEqual([
      ['transportation', 7],
    ])
    expect(roots[0]).not.toHaveProperty('meeting_topics')
  })

  it('auto-publishes only after calibration reaches 90 percent precision', () => {
    expect(assignmentReviewStatus(0.99, 0.89, 0.95)).toBe('pending')
    expect(assignmentReviewStatus(0.94, 0.95, 0.95)).toBe('pending')
    expect(assignmentReviewStatus(0.96, 0.95, 0.95)).toBe('approved')
  })

  it('drops unknown topics and untraceable evidence', () => {
    const valid = {
      topic_id: '11111111-1111-4111-8111-111111111111',
      confidence: 0.98,
      rationale: 'Budget vote',
      evidence: [{ quote: 'approved the budget', source: '7.03', page: 2 }],
    }
    const invalid = { ...valid, evidence: [{ ...valid.evidence[0], quote: 'invented quote' }] }
    expect(validateTopicAssignments(
      '<!-- page:2 --> approved the budget',
      new Set([valid.topic_id]),
      [valid, invalid]
    )).toEqual([valid])
  })

  it('rejects evidence with wrong source or page provenance', () => {
    const topicId = '11111111-1111-4111-8111-111111111111'
    const base = {
      topic_id: topicId,
      confidence: 0.98,
      rationale: 'Budget vote',
      evidence: [{ quote: 'approved the budget', source: '7.03 / Budget.pdf', page: 2 }],
    }
    expect(validateTopicAssignments(
      '<!-- page:2 --> approved the budget',
      new Set([topicId]),
      [base, { ...base, evidence: [{ ...base.evidence[0], page: 1 }] }],
      '7.03 / Budget.pdf'
    )).toEqual([base])
    expect(validateTopicAssignments(
      '<!-- page:2 --> approved the budget',
      new Set([topicId]),
      [{ ...base, evidence: [{ ...base.evidence[0], source: 'Other.pdf' }] }],
      '7.03 / Budget.pdf'
    )).toEqual([])
  })

  it('rolls chunk assignments up using max confidence and unique evidence', () => {
    const topicId = '11111111-1111-4111-8111-111111111111'
    const result = rollupTopicAssignments([
      {
        topic_id: topicId,
        confidence: 0.7,
        rationale: 'First chunk',
        evidence: [{ quote: 'budget', source: 'item', page: 1 }],
      },
      {
        topic_id: topicId,
        confidence: 0.9,
        rationale: 'Second chunk',
        evidence: [{ quote: 'vote', source: 'item', page: 2 }],
      },
    ])
    expect(result).toEqual([{
      topic_id: topicId,
      confidence: 0.9,
      rationale: 'Second chunk',
      evidence: [
        { quote: 'budget', source: 'item', page: 1 },
        { quote: 'vote', source: 'item', page: 2 },
      ],
    }])
  })

  it('limits concurrent classifier requests for oversized documents', async () => {
    let activeRequests = 0
    let maxActiveRequests = 0
    mockAnthropicCreate.mockImplementation(async () => {
      activeRequests++
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests)
      await new Promise((resolve) => setTimeout(resolve, 2))
      activeRequests--
      return {
        content: [{ type: 'text', text: '{"assignments":[],"suggestions":[]}' }],
      } as never
    })

    const markdown = Array.from(
      { length: 6 },
      (_, index) => `## Section ${index}\n${`word-${index} `.repeat(1_800)}`
    ).join('\n\n')
    await classifyMarkdownAgainstTopics({
      markdown,
      sourceLabel: 'Oversized attachment',
      topics: [],
      model: 'test-model',
    })

    expect(mockAnthropicCreate.mock.calls.length).toBeGreaterThan(2)
    expect(maxActiveRequests).toBe(2)
  })
})
