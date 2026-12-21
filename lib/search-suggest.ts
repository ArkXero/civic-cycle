/**
 * Search-as-you-type suggestions ("bel" → "bell schedule", "bell times").
 *
 * The index is a list of common phrases mined from meeting content: each
 * phrase is counted once per meeting it appears in, so a phrase that comes up
 * across many meetings ranks above one repeated in a single long summary.
 * Everything here is pure so it can be unit tested and cached by the caller.
 */

export interface SuggestionSource {
  /** Short curated phrases (summary topics, agenda titles). Weighted higher. */
  phrases: string[]
  /** Free text (summary prose). */
  text: string[]
}

export interface SuggestionEntry {
  phrase: string
  /** Weighted count of meetings the phrase appears in. */
  score: number
}

export interface SuggestionIndex {
  entries: SuggestionEntry[]
  /** Distinct single words, for typo fallback. */
  words: Map<string, number>
}

export interface Suggestion {
  text: string
  /** Characters of `text` that matched what was typed, for bolding the rest. */
  matchLength: number
}

const MAX_PHRASE_WORDS = 3
const CURATED_WEIGHT = 3
const MIN_SCORE = 3
/** A phrase must appear in at least this many meetings' curated phrases. */
const MIN_CURATED_DOCS = 2
/** Phrases in more than this share of meetings are boilerplate ("school board"). */
const MAX_DOC_SHARE = 0.6
/** Drop a phrase when this share of its uses continue into one longer phrase. */
const EXTENSION_SHARE = 0.7
/** Stopwords allowed inside a phrase ("superintendent of schools", "health and wellness"). */
const INNER_STOPWORDS = new Set(['of', 'and'])

// Words a suggestion may contain but never start or end with.
const STOPWORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below
  between both but by can could did do does doing down during each few for from further had has have having
  he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on
  once only or other our ours out over own same she should so some such than that the their theirs them then
  there these they this those through to too under until up upon very was we were what when where which while
  who whom why will with would you your yours per via within without among amid onto toward towards`
    .split(/\s+/)
    .filter(Boolean)
)

// Civic-summary filler that makes poor suggestions at a phrase edge
// ("board approved", "discussed several"), on top of plain stopwords.
const EDGE_FILLER = new Set(
  `approved approve approving approval discussed discuss discussion discussions several various including include
  includes included held hold met meeting meetings session sessions covering covered cover covers focused focus
  regarding related addressed address presented presentation presentations received receive reviewed review
  noted provided provide providing following followed new next prior previous current additional also well
  overall item items agenda key significant major among members member board's board staff motion motions
  unanimously unanimous voted vote votes passed carried seconded moved made make makes number numbers
  minutes draft day days week weeks month months year years ongoing future recent recently general specific
  certain multiple particular one two three four five six seven eight nine ten first second third
  began begin beginning captured called call scheduled conducted contains contained transcript transcripts
  section order noting stated emphasized highlighted indicated expressed described explained shared asked`
    .split(/\s+/)
    .filter(Boolean)
)

// Words that read as cut off at the end of a phrase ("budget public", "school board
// proposed"), though they start phrases fine ("public hearing", "proposed budget").
const DANGLING_END = new Set(
  'public proposed annual special regular fiscal joint local state federal national county'.split(' ')
)

// Words that read as the tail of a longer name when they start a phrase
// ("force bell schedule" is a slice of "task force bell schedule").
const NO_START = new Set(['force'])

/** Lowercase words, split into runs at punctuation so phrases never cross a clause. */
export function tokenizeClauses(text: string): string[][] {
  return text
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .split(/[.,;:!?()[\]{}"“”/\\|–—•\n]+|\s-\s/)
    .map((clause) =>
      clause
        .split(/\s+/)
        .map((word) => word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
        .filter((word) => word.length > 0)
    )
    .filter((words) => words.length > 0)
}

function isContentWord(word: string): boolean {
  return word.length >= 3 && !STOPWORDS.has(word) && !EDGE_FILLER.has(word) && /[a-z]/.test(word) && !/^\d/.test(word)
}

/** Every 1–3 word phrase in the text that starts and ends on a content word. */
export function extractPhrases(text: string): Set<string> {
  const phrases = new Set<string>()
  for (const words of tokenizeClauses(text)) {
    for (let start = 0; start < words.length; start++) {
      if (!isContentWord(words[start]) || NO_START.has(words[start])) continue
      for (let size = 1; size <= MAX_PHRASE_WORDS && start + size <= words.length; size++) {
        const slice = words.slice(start, start + size)
        if (slice.some((word) => /^\d+$/.test(word) && word.length > 4)) break
        if (size === 3 && STOPWORDS.has(slice[1]) && !INNER_STOPWORDS.has(slice[1])) break
        if (!isContentWord(slice[slice.length - 1])) continue
        if (size > 1 && DANGLING_END.has(slice[slice.length - 1])) continue
        phrases.add(slice.join(' '))
      }
    }
  }
  return phrases
}

/** Drop the item number BoardDocs puts on agenda titles ("7.03 FY 2027 …"). */
export function stripItemNumber(title: string): string {
  return title.replace(/^\s*\d+(?:\.\d+)*\s+/, '')
}

/** Plural/singular share one key, so "bell schedule" and "bell schedules" don't both show. */
function variantKey(phrase: string): string {
  return phrase
    .split(' ')
    .map((word) => {
      if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
      if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
      return word
    })
    .join(' ')
}

/** Build the phrase index from one source per meeting. */
export function buildSuggestionIndex(sources: SuggestionSource[]): SuggestionIndex {
  const scores = new Map<string, number>()
  const docCounts = new Map<string, number>()
  const curatedDocs = new Map<string, number>()
  const bump = (map: Map<string, number>, key: string, by: number) => map.set(key, (map.get(key) ?? 0) + by)

  for (const source of sources) {
    const curated = new Set<string>()
    for (const phrase of source.phrases) for (const p of extractPhrases(phrase)) curated.add(p)
    const prose = new Set<string>()
    for (const text of source.text) for (const p of extractPhrases(text)) if (!curated.has(p)) prose.add(p)

    for (const p of curated) {
      bump(scores, p, CURATED_WEIGHT)
      bump(docCounts, p, 1)
      bump(curatedDocs, p, 1)
    }
    for (const p of prose) {
      bump(scores, p, 1)
      bump(docCounts, p, 1)
    }
  }

  // Spelling fallback may land on any word the meetings use, even a very common one.
  const words = new Map<string, number>()
  for (const [phrase, score] of scores) {
    if (!phrase.includes(' ') && (curatedDocs.get(phrase) ?? 0) >= MIN_CURATED_DOCS) words.set(phrase, score)
  }

  // Prose only adds weight: a phrase must also show up in curated topics or titles,
  // which keeps out sentence fragments like "transcript provided contains".
  const maxDocs = Math.max(10, sources.length * MAX_DOC_SHARE)
  const kept = new Map<string, number>()
  for (const [phrase, score] of scores) {
    if (score < MIN_SCORE) continue
    if ((curatedDocs.get(phrase) ?? 0) < MIN_CURATED_DOCS) continue
    if ((docCounts.get(phrase) ?? 0) > maxDocs) continue
    kept.set(phrase, score)
  }

  // "budget public" is nearly always "budget public hearing": keep only the longer one.
  const longestExtension = new Map<string, number>()
  for (const [phrase, score] of kept) {
    const cut = phrase.lastIndexOf(' ')
    if (cut < 0) continue
    const parent = phrase.slice(0, cut)
    longestExtension.set(parent, Math.max(longestExtension.get(parent) ?? 0, score))
  }

  const best = new Map<string, SuggestionEntry>()
  for (const [phrase, score] of kept) {
    if ((longestExtension.get(phrase) ?? 0) >= score * EXTENSION_SHARE) continue
    const key = variantKey(phrase)
    const current = best.get(key)
    if (!current) best.set(key, { phrase, score })
    else best.set(key, { phrase: score > current.score ? phrase : current.phrase, score: current.score + score })
  }

  const entries = [...best.values()].sort((a, b) => b.score - a.score || a.phrase.localeCompare(b.phrase))
  return { entries, words }
}

export function normalizeQuery(query: string): string {
  return query.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trimStart()
}

/** Optimal string alignment distance, capped: enough for one or two typos. */
function editDistance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let prevPrev: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, prevPrev[j - 2] + 1)
      row.push(value)
      rowMin = Math.min(rowMin, value)
    }
    if (rowMin > cap) return cap + 1
    prevPrev = prev
    prev = row
  }
  return prev[b.length]
}

/**
 * Suggestions for what has been typed so far. Phrases that start with the
 * query rank first; phrases with a later word starting with it follow
 * ("bus" → "school bus routes"). The last word is treated as unfinished.
 * With no match, a close spelling of the first word is offered instead.
 */
export function suggest(index: SuggestionIndex, rawQuery: string, limit = 6): Suggestion[] {
  return suggestFrom(index, rawQuery, limit, true)
}

/**
 * `correct` allows one spelling correction. The retry after a correction runs
 * with it off, so a corrected word with nothing longer to offer can't recurse.
 */
function suggestFrom(index: SuggestionIndex, rawQuery: string, limit: number, correct: boolean): Suggestion[] {
  const query = normalizeQuery(rawQuery)
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const prefix: { entry: SuggestionEntry; rank: number }[] = []
  const inner: { entry: SuggestionEntry; rank: number }[] = []

  for (const entry of index.entries) {
    if (entry.phrase === trimmed) continue
    if (entry.phrase.startsWith(query)) {
      // Favor phrases that finish the thought over a bare echo of the word.
      const words = entry.phrase.split(' ').length
      prefix.push({ entry, rank: entry.score * (words > 1 ? 1.4 : 1) })
    } else if (entry.phrase.includes(' ' + trimmed)) {
      inner.push({ entry, rank: entry.score * 0.5 })
    }
  }

  const ranked = [
    ...prefix.sort((a, b) => b.rank - a.rank),
    ...inner.sort((a, b) => b.rank - a.rank),
  ]

  const out: Suggestion[] = []
  const seen = new Set<string>()
  for (const { entry } of ranked) {
    if (seen.has(entry.phrase)) continue
    seen.add(entry.phrase)
    out.push({ text: entry.phrase, matchLength: entry.phrase.startsWith(trimmed) ? trimmed.length : 0 })
    if (out.length >= limit) break
  }
  if (out.length > 0) return out

  if (trimmed.includes(' ')) {
    // Every typed word may be unfinished: "cap imp" → "capital improvement".
    const wordPrefix = matchWordPrefixes(index, trimmed.split(' '), limit)
    if (wordPrefix.length > 0) return wordPrefix
  }
  if (!correct || trimmed.length < 4) return out

  if (trimmed.includes(' ')) {
    // Fix each finished word ("mentl health" → "mental health") and try once more.
    const words = trimmed.split(' ')
    const fixed = words.map((word) =>
      word.length < 4 || index.words.has(word) ? word : closestWord(index, word, (w) => w) ?? word
    )
    const corrected = fixed.join(' ')
    if (corrected === trimmed) return out
    const retry = suggestFrom(index, corrected + (query.endsWith(' ') ? ' ' : ''), limit, false)
    const exact = index.entries.some((entry) => entry.phrase === corrected)
    return (exact ? [{ text: corrected, matchLength: 0 }, ...retry] : retry)
      .map((suggestion) => ({ ...suggestion, matchLength: 0 }))
      .slice(0, limit)
  }

  // A correctly spelled word with nothing longer to suggest: nothing to correct.
  if (index.words.has(trimmed)) return out

  // Typo fallback, like a library catalog's "did you mean": nearest common word,
  // judged on the whole word first and then on a same-length prefix of it.
  const correction = closestWord(index, trimmed, (word) => word) ?? closestWord(index, trimmed, (word) => word.slice(0, trimmed.length))
  if (!correction || correction === trimmed) return out
  // Nothing here is what was typed, so none of it is drawn as typed.
  return [{ text: correction, matchLength: 0 }, ...suggestFrom(index, `${correction} `, limit, false)]
    .map((suggestion) => ({ ...suggestion, matchLength: 0 }))
    .slice(0, limit)
}

function closestWord(index: SuggestionIndex, typed: string, view: (word: string) => string): string | null {
  const cap = typed.length >= 7 ? 2 : 1
  let bestWord: string | null = null
  let bestDistance = cap + 1
  let bestScore = 0
  for (const [word, score] of index.words) {
    if (Math.abs(word.length - typed.length) > cap && view(word) === word) continue
    const distance = editDistance(typed, view(word), cap)
    if (distance < bestDistance || (distance === bestDistance && score > bestScore)) {
      bestWord = word
      bestDistance = distance
      bestScore = score
    }
  }
  return bestDistance <= cap ? bestWord : null
}

/** Phrases with consecutive words starting with each typed word, phrase-start matches first. */
function matchWordPrefixes(index: SuggestionIndex, typed: string[], limit: number): Suggestion[] {
  const ranked: { phrase: string; rank: number }[] = []
  for (const entry of index.entries) {
    const words = entry.phrase.split(' ')
    for (let start = 0; start + typed.length <= words.length; start++) {
      if (typed.every((token, k) => words[start + k].startsWith(token))) {
        ranked.push({ phrase: entry.phrase, rank: entry.score * (start === 0 ? 1 : 0.5) })
        break
      }
    }
  }
  return ranked
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ phrase }) => ({ text: phrase, matchLength: 0 }))
}
