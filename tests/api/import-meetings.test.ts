import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const mocks = vi.hoisted(() => ({
  listMeetings: vi.fn(),
  refreshMeeting: vi.fn(),
  logActivity: vi.fn(),
  latestMeeting: vi.fn(),
  pollResults: vi.fn(),
  latestCutoff: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'order', 'limit']) {
      query[method] = vi.fn().mockReturnValue(query)
    }
    query.lte = mocks.latestCutoff.mockReturnValue(query)
    query.maybeSingle = mocks.latestMeeting
    return { from: () => query, rpc: vi.fn() }
  },
}))

vi.mock('@/lib/boarddocs', () => ({
  listMeetings: (...args: unknown[]) => mocks.listMeetings(...args),
}))

vi.mock('@/lib/boarddocs-refresh', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/boarddocs-refresh')>(),
  boardDocsResultsGraceDays: () => 21,
  isFutureBoardDocsMeeting: (date: Date) => date > new Date('2026-09-23T23:59:59Z'),
  shouldPollBoardDocsResults: (...args: unknown[]) => mocks.pollResults(...args),
  refreshBoardDocsMeeting: (...args: unknown[]) => mocks.refreshMeeting(...args),
}))

vi.mock('@/lib/activity', () => ({
  ActivityTypes: { MEETING_IMPORTED: 'meeting_imported' },
  logActivity: (...args: unknown[]) => mocks.logActivity(...args),
}))

import { runImport } from '@/app/api/cron/import-meetings/route'

describe('BoardDocs import cron', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-23T16:00:00.000Z'))
    vi.clearAllMocks()
    mocks.latestMeeting.mockResolvedValue({ data: { meeting_date: '2026-09-01' }, error: null })
    mocks.pollResults.mockReturnValue(true)
    mocks.refreshMeeting.mockResolvedValue({ status: 'awaiting_results', meetingId: 'saved-meeting', itemCount: 1 })
    mocks.logActivity.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('counts a thrown refresh as a failed import', async () => {
    mocks.listMeetings.mockResolvedValue([{
      id: 'BOARD-DOCS-1',
      name: 'Regular Meeting',
      date: new Date('2026-09-20T12:00:00.000Z'),
      numberDate: '20260920',
      unid: 'UNID',
    }])
    mocks.refreshMeeting.mockRejectedValue(new Error('BoardDocs timed out'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await expect(runImport('fairfax')).resolves.toBeUndefined()

    expect(errorSpy).toHaveBeenCalledWith(
      'Failed to import fairfax meeting "Regular Meeting":',
      'BoardDocs timed out'
    )
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('1 failed'))
    expect(mocks.logActivity).not.toHaveBeenCalled()
  })

  it('catches up every meeting type after the district latest date beyond 60 days', async () => {
    mocks.latestMeeting.mockResolvedValue({ data: { meeting_date: '2026-06-01' }, error: null })
    mocks.pollResults.mockReturnValue(false)
    const committee = {
      id: 'COMMITTEE', name: 'Policy Subcommittee Meeting',
      date: new Date('2026-06-15T12:00:00Z'), numberDate: '20260615', unid: 'UNID',
    }
    mocks.listMeetings.mockResolvedValue([committee])
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await runImport('arlington')

    expect(mocks.refreshMeeting).toHaveBeenCalledWith(expect.anything(), 'arlington', committee)
  })

  it('imports chronologically so a failure cannot advance the catch-up date past missing content', async () => {
    const earlier = {
      id: 'EARLIER', name: 'Regular Meeting',
      date: new Date('2026-09-10T12:00:00Z'), numberDate: '20260910', unid: 'UNID',
    }
    const later = { ...earlier, id: 'LATER', date: new Date('2026-09-20T12:00:00Z'), numberDate: '20260920' }
    mocks.listMeetings.mockResolvedValue([later, earlier])
    mocks.refreshMeeting.mockResolvedValue({ status: 'refresh_failed', meetingId: 'saved', itemCount: 0, error: 'timeout' })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await runImport('fairfax')

    expect(mocks.refreshMeeting).toHaveBeenCalledTimes(1)
    expect(mocks.refreshMeeting).toHaveBeenCalledWith(expect.anything(), 'fairfax', earlier)
  })

  it('keeps old history out of the first import for a district without meetings', async () => {
    mocks.latestMeeting.mockResolvedValue({ data: null, error: null })
    const recent = {
      id: 'RECENT', name: 'Governance Committee Meeting',
      date: new Date('2026-09-20T12:00:00Z'), numberDate: '20260920', unid: 'UNID',
    }
    mocks.listMeetings.mockResolvedValue([
      { ...recent, id: 'OLD', date: new Date('2025-01-01T12:00:00Z'), numberDate: '20250101' },
      recent,
    ])
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await runImport('fairfax')

    expect(mocks.refreshMeeting).toHaveBeenCalledTimes(1)
    expect(mocks.refreshMeeting).toHaveBeenCalledWith(expect.anything(), 'fairfax', recent)
  })

  it('does not import when the database catch-up date cannot be read', async () => {
    mocks.latestMeeting.mockResolvedValue({ data: null, error: { message: 'Database unavailable' } })
    mocks.listMeetings.mockResolvedValue([{
      id: 'RECENT', name: 'Regular Meeting',
      date: new Date('2026-09-20T12:00:00Z'), numberDate: '20260920', unid: 'UNID',
    }])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await runImport('fairfax')

    expect(mocks.refreshMeeting).not.toHaveBeenCalled()
  })

  it('excludes future database meetings from the catch-up date query', async () => {
    mocks.listMeetings.mockResolvedValue([])
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await runImport('fairfax')

    expect(mocks.latestCutoff).toHaveBeenCalledWith('meeting_date', '2026-09-23')
  })

  it('continues other districts after a refresh failure', async () => {
    mocks.listMeetings.mockResolvedValue([{
      id: 'MEETING', name: 'Committee Meeting',
      date: new Date('2026-09-20T12:00:00Z'), numberDate: '20260920', unid: 'UNID',
    }])
    mocks.refreshMeeting.mockRejectedValueOnce(new Error('BoardDocs timed out'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await runImport(null)

    expect(mocks.refreshMeeting.mock.calls.map(call => call[1])).toEqual([
      'fairfax', 'loudoun', 'prince-william', 'arlington',
    ])
  })
})
