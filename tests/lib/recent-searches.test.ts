import { describe, expect, it } from 'vite-plus/test'
import { addRecentSearch, MAX_RECENT_SEARCHES, parseRecentSearches } from '@/lib/recent-searches'

describe('addRecentSearch', () => {
  it('puts the newest search first and drops case-insensitive duplicates', () => {
    expect(addRecentSearch(['budget', 'bus routes'], '  Bus   Routes ')).toEqual(['Bus Routes', 'budget'])
  })

  it(`keeps at most ${MAX_RECENT_SEARCHES}`, () => {
    const list = ['a', 'b', 'c', 'd', 'e']
    expect(addRecentSearch(list, 'f')).toEqual(['f', 'a', 'b', 'c', 'd'])
  })

  it('ignores blank queries', () => {
    expect(addRecentSearch(['budget'], '   ')).toEqual(['budget'])
  })
})

describe('parseRecentSearches', () => {
  it('reads a stored list', () => {
    expect(parseRecentSearches('["budget","later start"]')).toEqual(['budget', 'later start'])
  })

  it('returns [] for missing, malformed or non-list values', () => {
    expect(parseRecentSearches(null)).toEqual([])
    expect(parseRecentSearches('{not json')).toEqual([])
    expect(parseRecentSearches('{"q":"budget"}')).toEqual([])
  })

  it('drops non-string and blank entries', () => {
    expect(parseRecentSearches('["budget", 4, "", null, "  "]')).toEqual(['budget'])
  })
})
