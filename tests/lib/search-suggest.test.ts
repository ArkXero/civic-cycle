import { describe, expect, it } from 'vite-plus/test'
import {
  buildSuggestionIndex,
  extractPhrases,
  normalizeQuery,
  stripItemNumber,
  suggest,
  type SuggestionSource,
} from '@/lib/search-suggest'

/** n meetings that each mention the given curated phrases and prose. */
function meetings(n: number, phrases: string[], text: string[] = []): SuggestionSource[] {
  return Array.from({ length: n }, () => ({ phrases, text }))
}

const texts = (results: { text: string }[]) => results.map((result) => result.text)

describe('extractPhrases', () => {
  it('keeps 1–3 word phrases that start and end on content words', () => {
    const phrases = extractPhrases('The Board discussed the proposed bell schedule change.')
    expect(phrases).toContain('bell schedule')
    expect(phrases).toContain('bell schedule change')
    expect(phrases).not.toContain('the board')
    expect(phrases).not.toContain('discussed')
  })

  it('never crosses punctuation', () => {
    expect(extractPhrases('budget, transportation')).not.toContain('budget transportation')
  })

  it('allows "of"/"and" inside a phrase but not other stopwords', () => {
    expect(extractPhrases('health and wellness')).toContain('health and wellness')
    expect(extractPhrases('school in falls church')).not.toContain('school in falls')
  })

  it('does not end a phrase on a dangling word', () => {
    expect(extractPhrases('budget public hearing')).not.toContain('budget public')
    expect(extractPhrases('budget public hearing')).toContain('budget public hearing')
  })

  it('does not start a phrase mid-name', () => {
    expect(extractPhrases('task force bell schedule')).not.toContain('force bell schedule')
    expect(extractPhrases('task force bell schedule')).toContain('task force')
  })

  it('handles empty text', () => {
    expect(extractPhrases('')).toEqual(new Set())
  })
})

describe('stripItemNumber', () => {
  it('drops a leading BoardDocs item number', () => {
    expect(stripItemNumber('7.03 FY 2027 Midyear Budget Review')).toBe('FY 2027 Midyear Budget Review')
    expect(stripItemNumber('Budget Review')).toBe('Budget Review')
  })
})

describe('normalizeQuery', () => {
  it('lowercases, strips symbols and keeps a trailing space', () => {
    expect(normalizeQuery('  Bell   Schedule! ')).toBe('bell schedule ')
  })
})

describe('suggest', () => {
  const index = buildSuggestionIndex([
    ...meetings(20, ['Bell schedule change', 'Mental health services'], ['The board discussed the bell schedule.']),
    ...meetings(15, ['Bell schedule', 'Mental health']),
    ...meetings(8, ['Budget public hearing', 'Transportation task force']),
    ...meetings(5, ['Belvoir Elementary renovation']),
    ...meetings(3, ['School bus safety']),
    // Prose-only phrases never become suggestions on their own.
    ...meetings(30, [], ['The transcript provided contains beliefs about bells.']),
  ])

  it('completes a prefix with the most common phrases first', () => {
    const results = suggest(index, 'bel')
    expect(texts(results)[0]).toBe('bell schedule')
    expect(texts(results)).toContain('belvoir elementary renovation')
    expect(results[0].matchLength).toBe(3)
  })

  it('prefers the full phrase over a fragment that almost always continues', () => {
    expect(texts(suggest(index, 'budget pub'))).toEqual(['budget public hearing'])
    expect(texts(suggest(index, 'transportation t'))).toEqual(['transportation task force'])
  })

  it('matches a later word after phrase-start matches', () => {
    expect(texts(suggest(index, 'bus'))).toContain('school bus safety')
  })

  it('ignores phrases only seen in prose', () => {
    expect(texts(suggest(index, 'transcript'))).toEqual([])
    expect(texts(suggest(index, 'belief'))).toEqual([])
  })

  it('does not echo exactly what was typed', () => {
    expect(texts(suggest(index, 'bell schedule'))).not.toContain('bell schedule')
  })

  it('treats every typed word as possibly unfinished', () => {
    expect(texts(suggest(index, 'bel sch'))).toEqual(['bell schedule', 'bell schedule change'])
    expect(texts(suggest(index, 'sch bu'))).toEqual(['school bus safety'])
  })

  it('corrects a misspelled word', () => {
    expect(texts(suggest(index, 'mentl'))[0]).toBe('mental')
    expect(suggest(index, 'mentl').every((suggestion) => suggestion.matchLength === 0)).toBe(true)
    expect(texts(suggest(index, 'mentl health'))[0]).toBe('mental health')
  })

  it('returns nothing for short, empty or unmatched queries', () => {
    expect(suggest(index, 'b')).toEqual([])
    expect(suggest(index, '   ')).toEqual([])
    expect(suggest(index, 'xqzv')).toEqual([])
  })

  it('respects the limit', () => {
    expect(suggest(index, 'be', 2)).toHaveLength(2)
  })

  it('stops when a correct or corrected word has nothing longer to offer', () => {
    const small = buildSuggestionIndex(meetings(2, ['Budget']))
    expect(suggest(small, 'budget')).toEqual([])
    expect(texts(suggest(small, 'budgte'))).toEqual(['budget'])
    expect(suggest(small, 'budget review')).toEqual([])
    expect(texts(suggest(small, 'budgte review'))).toEqual([])
  })

  it('works on an empty index', () => {
    expect(suggest(buildSuggestionIndex([]), 'budget')).toEqual([])
  })
})
