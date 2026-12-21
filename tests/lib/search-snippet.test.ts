import { describe, expect, it } from 'vite-plus/test'
import {
  normalizeSearchHits,
  parseSearchSort,
  parseSearchSources,
  parseSnippet,
  searchHitHref,
  type SearchHit,
} from '@/lib/search-snippet'

describe('parseSnippet', () => {
  it('splits ts_headline output into highlighted and plain segments', () => {
    expect(parseSnippet('FY27 <mark>Budget</mark> Adoption')).toEqual([
      { text: 'FY27 ', highlight: false },
      { text: 'Budget', highlight: true },
      { text: ' Adoption', highlight: false },
    ])
  })

  it('never returns markup: source HTML stays inert text', () => {
    const segments = parseSnippet('<img src=x onerror=alert(1)> <mark>budget</mark> <script>bad()</script>')
    const highlighted = segments.filter((segment) => segment.highlight)
    expect(highlighted).toEqual([{ text: 'budget', highlight: true }])
    // Plain text is rendered by React as escaped text, so it only needs to be a string.
    for (const segment of segments) expect(typeof segment.text).toBe('string')
  })

  it('strips markdown noise and collapses whitespace', () => {
    expect(parseSnippet('## Table\n| a | <mark>bus</mark> |\n\n**contract**')).toEqual([
      { text: 'Table a ', highlight: false },
      { text: 'bus', highlight: true },
      { text: ' contract', highlight: false },
    ])
  })

  it('caps very long snippets', () => {
    const text = parseSnippet('word '.repeat(500)).map((segment) => segment.text).join('')
    expect(text.length).toBeLessThanOrEqual(401)
    expect(text.endsWith('…')).toBe(true)
  })

  it('handles empty and non-string input', () => {
    expect(parseSnippet('')).toEqual([])
    expect(parseSnippet(null)).toEqual([])
  })
})

describe('normalizeSearchHits', () => {
  it('keeps valid hits and drops malformed ones', () => {
    const hits = normalizeSearchHits([
      { source_type: 'motion', source_id: 'm1', label: 'Motion on 7.04 – passed 10-2', item_order: '7.04', url: null, snippet: '<mark>budget</mark>' },
      { source_type: 'nope', source_id: 'x' },
      { source_type: 'summary' },
      'junk',
    ])
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ sourceType: 'motion', sourceId: 'm1', itemOrder: '7.04' })
  })

  it('only allows BoardDocs https attachment links', () => {
    const [good, bad] = normalizeSearchHits([
      { source_type: 'document', source_id: 'd1', url: 'https://go.boarddocs.com/va/fcps/Board.nsf/files/x.pdf' },
      { source_type: 'document', source_id: 'd2', url: 'javascript:alert(1)' },
    ])
    expect(good.url).toBe('https://go.boarddocs.com/va/fcps/Board.nsf/files/x.pdf')
    expect(bad.url).toBeNull()
  })

  it('returns [] for non-arrays', () => {
    expect(normalizeSearchHits(null)).toEqual([])
    expect(normalizeSearchHits({})).toEqual([])
  })
})

describe('searchHitHref', () => {
  const base: SearchHit = { sourceType: 'summary', sourceId: 's', label: '', itemOrder: null, url: null, segments: [] }

  it('links agenda items and motions to their agenda anchor', () => {
    expect(searchHitHref('m1', { ...base, sourceType: 'agenda_item', itemOrder: '7.04' })).toBe('/meetings/m1#item-7-04')
    expect(searchHitHref('m1', { ...base, sourceType: 'motion', itemOrder: '7.04' })).toBe('/meetings/m1#item-7-04')
  })

  it('opens attachments on BoardDocs, falling back to the meeting', () => {
    expect(searchHitHref('m1', { ...base, sourceType: 'document', url: 'https://go.boarddocs.com/f.pdf' })).toBe('https://go.boarddocs.com/f.pdf')
    expect(searchHitHref('m1', { ...base, sourceType: 'document' })).toBe('/meetings/m1')
  })

  it('links summaries to the meeting page', () => {
    expect(searchHitHref('m1', base)).toBe('/meetings/m1')
  })
})

describe('search param parsing', () => {
  it('accepts repeated and comma-separated sources, ignoring unknown ones', () => {
    expect(parseSearchSources(['motion', 'document,bogus', 'motion'])).toEqual(['motion', 'document'])
    expect(parseSearchSources(['bogus'])).toBeUndefined()
    expect(parseSearchSources([])).toBeUndefined()
  })

  it('defaults sort to relevance', () => {
    expect(parseSearchSort('date')).toBe('date')
    expect(parseSearchSort('DROP TABLE')).toBe('relevance')
    expect(parseSearchSort(null)).toBe('relevance')
  })
})
