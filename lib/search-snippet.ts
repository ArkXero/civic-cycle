import { agendaAnchor } from '@/lib/agenda-anchor'

export const SEARCH_SOURCE_TYPES = ['summary', 'agenda_item', 'motion', 'document', 'meeting'] as const
export type SearchSourceType = (typeof SEARCH_SOURCE_TYPES)[number]

export const SEARCH_SORTS = ['relevance', 'date'] as const
export type SearchSort = (typeof SEARCH_SORTS)[number]

export interface SnippetSegment {
  text: string
  highlight: boolean
}

export interface SearchHit {
  sourceType: SearchSourceType
  sourceId: string
  label: string
  itemOrder: string | null
  url: string | null
  segments: SnippetSegment[]
}

const MAX_SNIPPET_CHARS = 400

/**
 * Turn a ts_headline snippet into plain-text segments. The database marks
 * matches with <mark>…</mark>; everything else is source text that may hold
 * markdown or HTML. Returning segments (never HTML) means the UI renders the
 * snippet as escaped React text and nothing in a document can inject markup.
 */
export function parseSnippet(raw: unknown): SnippetSegment[] {
  if (typeof raw !== 'string' || raw.length === 0) return []

  const segments: SnippetSegment[] = []
  let highlight = false
  let length = 0

  for (const part of raw.split(/(<mark>|<\/mark>)/)) {
    if (part === '<mark>') {
      highlight = true
      continue
    }
    if (part === '</mark>') {
      highlight = false
      continue
    }

    // Drop markdown table/heading/emphasis noise and collapse whitespace.
    const text = part.replace(/[#*_`|>]+/g, ' ').replace(/\s+/g, ' ')
    if (text.trim().length === 0 && !highlight) {
      if (segments.length > 0 && !segments[segments.length - 1].text.endsWith(' ')) {
        segments.push({ text: ' ', highlight: false })
      }
      continue
    }

    const remaining = MAX_SNIPPET_CHARS - length
    if (remaining <= 0) break
    const clipped = text.length > remaining ? `${text.slice(0, remaining).trimEnd()}…` : text
    length += clipped.length

    const previous = segments[segments.length - 1]
    if (previous && previous.highlight === highlight) {
      previous.text += clipped
    } else {
      segments.push({ text: clipped, highlight })
    }
  }

  if (segments.length > 0) {
    segments[0].text = segments[0].text.trimStart()
    const last = segments[segments.length - 1]
    last.text = last.text.trimEnd()
  }
  return segments.filter((segment) => segment.text.length > 0)
}

/**
 * Mark snippets that start or stop mid-sentence with an ellipsis, so a cut
 * passage reads as an excerpt rather than as broken text. Also normalizes
 * ts_headline's " ... " fragment delimiter to a single ellipsis character.
 */
export function withContinuation(segments: SnippetSegment[]): SnippetSegment[] {
  if (segments.length === 0) return segments

  const out = segments.map((segment) => ({
    ...segment,
    text: segment.text.replace(/\s*\.\.\.\s*/g, ' … '),
  }))

  const first = out[0]
  const firstChar = first.text.trimStart().charAt(0)
  if (firstChar && !/[A-Z0-9"“'‘(…]/.test(firstChar)) {
    out.unshift({ text: '…', highlight: false })
  }

  const last = out[out.length - 1]
  const lastChar = last.text.trimEnd().slice(-1)
  if (lastChar && !/[.!?:;"”')…]/.test(lastChar)) {
    out.push({ text: '…', highlight: false })
  }
  return out
}

/**
 * Agenda item labels arrive as "Agenda item 7.03: 7.03 FY 2027 …" because
 * BoardDocs titles already start with the item number. The source badge says
 * "Agenda", so drop the prefix and keep the number once.
 */
export function tidyHitLabel(label: string, sourceType: SearchSourceType, itemOrder: string | null): string {
  if (sourceType !== 'agenda_item' || !itemOrder) return label
  const prefix = `Agenda item ${itemOrder}: `
  if (!label.startsWith(prefix)) return label
  const title = label.slice(prefix.length).trim()
  return title.startsWith(itemOrder) ? title : `${itemOrder} ${title}`
}

function isSourceType(value: unknown): value is SearchSourceType {
  return typeof value === 'string' && (SEARCH_SOURCE_TYPES as readonly string[]).includes(value)
}

function safeBoardDocsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.startsWith('https://go.boarddocs.com/') ? value : null
}

/** Validate the RPC's `hits` jsonb into typed, render-safe hits. */
export function normalizeSearchHits(raw: unknown): SearchHit[] {
  if (!Array.isArray(raw)) return []

  const hits: SearchHit[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const hit = entry as Record<string, unknown>
    if (!isSourceType(hit.source_type) || typeof hit.source_id !== 'string') continue

    const itemOrder = typeof hit.item_order === 'string' ? hit.item_order : null
    hits.push({
      sourceType: hit.source_type,
      sourceId: hit.source_id,
      label: typeof hit.label === 'string' ? tidyHitLabel(hit.label, hit.source_type, itemOrder) : '',
      itemOrder,
      url: safeBoardDocsUrl(hit.url),
      segments: parseSnippet(hit.snippet),
    })
  }
  return hits
}

/**
 * Where a hit should link. Attachments open the BoardDocs file; agenda items
 * and motions jump to their agenda group on the meeting page.
 */
export function searchHitHref(meetingId: string, hit: SearchHit): string {
  if (hit.sourceType === 'document' && hit.url) return hit.url
  const base = `/meetings/${meetingId}`
  if (hit.itemOrder && (hit.sourceType === 'agenda_item' || hit.sourceType === 'motion')) {
    return `${base}#${agendaAnchor(hit.itemOrder)}`
  }
  return base
}

export function parseSearchSources(values: string[]): SearchSourceType[] | undefined {
  const sources = [...new Set(values.flatMap((value) => value.split(',')))]
    .map((value) => value.trim())
    .filter(isSourceType)
  return sources.length > 0 ? sources : undefined
}

export function parseSearchSort(value: string | null | undefined): SearchSort {
  return value === 'date' ? 'date' : 'relevance'
}

export const SEARCH_SOURCE_LABELS: Record<SearchSourceType, string> = {
  summary: 'Summary',
  agenda_item: 'Agenda',
  motion: 'Motion',
  document: 'Attachment',
  meeting: 'Transcript',
}
