'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Command } from 'cmdk'
import { ArrowRight, History, Moon, PanelTop, Search, Sparkles, Sun, X } from 'lucide-react'
import { useTheme } from 'next-themes'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Snippet } from '@/components/search/search-result-card'
import { docketDate } from '@/components/record/format'
import type { NavLink } from '@/lib/constants'
import { withContinuation } from '@/lib/search-snippet'
import { setNavLabelMode, useNavLabelMode } from '@/hooks/use-nav-label-mode'
import { clearRecentSearches, rememberSearch, useHasSearched, useRecentSearches } from '@/hooks/use-recent-searches'
import { cn } from '@/lib/utils'
import type { SearchResultMeeting } from '@/types'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  links: NavLink[]
}

// Design-system accents: gold for the menu's own wording (headings and status
// lines), teal for each row's leading icon. Light mode uses the darker gold
// so it stays readable on white.
const GOLD_TEXT = 'text-amber-dark dark:text-accent'

const itemClass =
  'flex cursor-default select-none items-center gap-3 rounded-md px-3 py-2.5 text-sm text-foreground outline-none data-[selected=true]:bg-secondary [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground [&>svg:first-child]:text-primary'

const groupClass =
  'px-2 pb-1 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-amber-dark dark:[&_[cmdk-group-heading]]:text-accent'

const SEARCH_ITEM = '__search__'
const MEETING_PREFIX = 'meeting:'
const SUGGESTION_PREFIX = 'suggest:'
const SUGGEST_DEBOUNCE_MS = 60
const LIVE_RESULTS = 5
const MIN_LIVE_QUERY = 2
const DEBOUNCE_MS = 200
const SUGGESTED_SEARCHES = ['budget', 'bell schedules', 'mental health']

// Plain substring matching (cmdk's default is fuzzy, which surfaces odd matches for
// short queries). Suggestions and live meeting results were already matched by the server, and the
// "see all results" item always stays visible.
function filterItems(value: string, search: string, keywords?: string[]) {
  if (value === SEARCH_ITEM || value.startsWith(MEETING_PREFIX) || value.startsWith(SUGGESTION_PREFIX)) return 1
  const haystack = [value, ...(keywords ?? [])].join(' ').toLowerCase()
  return haystack.includes(search.trim().toLowerCase()) ? 1 : 0
}

type LiveState =
  | { status: 'idle' }
  | { status: 'loading'; query: string; previous: LiveResults | null }
  | { status: 'done'; results: LiveResults }
  | { status: 'error'; query: string }

interface LiveResults {
  query: string
  meetings: SearchResultMeeting[]
  count: number
}

/** Top meetings for the query, fetched as the user types (debounced, stale requests aborted). */
function useLiveResults(query: string, enabled: boolean): LiveState {
  const [state, setState] = useState<LiveState>({ status: 'idle' })

  useEffect(() => {
    if (!enabled || query.length < MIN_LIVE_QUERY) {
      setState({ status: 'idle' })
      return
    }

    setState((current) => ({
      status: 'loading',
      query,
      previous: current.status === 'done' ? current.results : current.status === 'loading' ? current.previous : null,
    }))

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, pageSize: String(LIVE_RESULTS) })
        const response = await fetch(`/api/search?${params.toString()}`, { signal: controller.signal })
        if (!response.ok) throw new Error(`Search failed: ${response.status}`)
        const body = (await response.json()) as { data?: SearchResultMeeting[]; count?: number }
        setState({
          status: 'done',
          results: { query, meetings: body.data ?? [], count: body.count ?? 0 },
        })
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('Command palette search failed:', error)
        setState({ status: 'error', query })
      }
    }, DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, enabled])

  return state
}

interface Suggestion {
  text: string
  matchLength: number
}

/**
 * Autocomplete phrases for what has been typed ("bel" → "bell schedule").
 * Fast and quiet: the last list stays up while the next loads, and a failure
 * just means no suggestions.
 */
function useSuggestions(query: string, enabled: boolean): Suggestion[] {
  const [state, setState] = useState<{ query: string; suggestions: Suggestion[] }>({ query: '', suggestions: [] })

  useEffect(() => {
    if (!enabled || query.length < MIN_LIVE_QUERY) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search/suggest?${new URLSearchParams({ q: query }).toString()}`, {
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`Suggest failed: ${response.status}`)
        const body = (await response.json()) as { suggestions?: Suggestion[] }
        setState({ query, suggestions: body.suggestions ?? [] })
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('Search suggestions failed:', error)
        setState({ query, suggestions: [] })
      }
    }, SUGGEST_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, enabled])

  if (query.length < MIN_LIVE_QUERY) return []
  if (state.query === query) return state.suggestions
  // While the next list loads, keep the earlier suggestions that still fit what's typed.
  const typed = query.toLowerCase()
  return state.suggestions.filter((suggestion) => suggestion.text.startsWith(typed))
}

/** Google-style: what you typed stays plain, the completion is bold. */
function SuggestionText({ suggestion }: { suggestion: Suggestion }) {
  const typed = suggestion.text.slice(0, suggestion.matchLength)
  const rest = suggestion.text.slice(suggestion.matchLength)
  return (
    <span className="min-w-0 flex-1 truncate">
      {typed && <span className="text-muted-foreground">{typed}</span>}
      <span className="font-semibold">{rest}</span>
    </span>
  )
}

export function CommandPalette({ open, onOpenChange, links }: CommandPaletteProps) {
  const router = useRouter()
  const { resolvedTheme, setTheme } = useTheme()
  const navLabelMode = useNavLabelMode()
  const recentSearches = useRecentSearches()
  const hasSearched = useHasSearched()
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const live = useLiveResults(trimmed, open)
  const suggestions = useSuggestions(trimmed, open)

  // ⌘K / Ctrl+K toggles the palette from anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const run = (action: () => void) => {
    onOpenChange(false)
    setQuery('')
    action()
  }

  const searchFor = (text: string) =>
    run(() => {
      rememberSearch(text)
      router.push(`/search?q=${encodeURIComponent(text)}`)
    })

  const shown =
    live.status === 'done' ? live.results : live.status === 'loading' ? live.previous : null
  const stale = shown !== null && shown.query !== trimmed
  const loading = live.status === 'loading'
  const exactCount = live.status === 'done' && live.results.query === trimmed ? live.results.count : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[14%] max-w-[640px] translate-y-0 gap-0 overflow-hidden border-border bg-popover p-0 shadow-2xl data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 sm:rounded-xl">
        <DialogTitle className="sr-only">Search Civic Cycle</DialogTitle>
        <DialogDescription className="sr-only">
          Search every meeting, or jump to a page.
        </DialogDescription>
        <Command loop filter={filterItems} className="flex min-w-0 flex-col">
          <div className="flex items-center gap-3 border-b border-border px-4 pr-12">
            <Search className="size-[18px] shrink-0 text-primary" aria-hidden="true" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search meetings, motions, attachments…"
              className="h-14 w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
            {loading && (
              <span
                aria-hidden="true"
                className="size-4 shrink-0 animate-spin rounded-full border-2 border-border border-t-primary motion-reduce:animate-none"
              />
            )}
          </div>

          <Command.List className="max-h-[min(480px,62vh)] overflow-y-auto overscroll-contain py-1">
            <Command.Empty className={cn('px-4 py-10 text-center text-sm', GOLD_TEXT)}>
              Nothing matches.
            </Command.Empty>

            {trimmed ? (
              <>
                {/* First and selected by default, so Enter searches exactly what was typed. */}
                <Command.Group className="px-2 pt-2">
                  <Command.Item value={SEARCH_ITEM} onSelect={() => searchFor(trimmed)} className={itemClass}>
                    <Search aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">
                      {exactCount !== null && exactCount > 0
                        ? <>See all {exactCount.toLocaleString()} meeting{exactCount === 1 ? '' : 's'} mentioning </>
                        : <>Search all meetings for </>}
                      <span className="font-semibold">“{trimmed}”</span>
                    </span>
                    <ArrowRight aria-hidden="true" />
                  </Command.Item>
                </Command.Group>

                {suggestions.length > 0 && (
                  <Command.Group heading="Suggestions" className={groupClass}>
                    {suggestions.map((suggestion) => (
                      <Command.Item
                        key={suggestion.text}
                        value={`${SUGGESTION_PREFIX}${suggestion.text}`}
                        onSelect={() => searchFor(suggestion.text)}
                        className={itemClass}
                      >
                        <Search aria-hidden="true" />
                        <SuggestionText suggestion={suggestion} />
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {/* cmdk hides a group with no items, so the status lines live outside it. */}
                {shown && shown.meetings.length > 0 && (
                  <Command.Group heading="Meetings" className={groupClass}>
                    {shown?.meetings.map((meeting) => (
                      <MeetingItem
                        key={meeting.id}
                        meeting={meeting}
                        stale={stale}
                        onSelect={() =>
                          run(() => {
                            rememberSearch(trimmed)
                            router.push(`/meetings/${meeting.id}`)
                          })
                        }
                      />
                    ))}
                  </Command.Group>
                )}

                {loading && !shown && (
                  <Command.Loading>
                    <div aria-label="Loading meetings" className="space-y-1 px-5 py-1">
                      {[0, 1, 2].map((row) => (
                        <div key={row} className="flex items-center gap-3 py-2">
                          <div className="h-9 w-11 animate-pulse rounded-md bg-secondary motion-reduce:animate-none" />
                          <div className="flex-1 space-y-1.5">
                            <div className="h-3 w-2/5 animate-pulse rounded bg-secondary motion-reduce:animate-none" />
                            <div className="h-3 w-4/5 animate-pulse rounded bg-secondary/70 motion-reduce:animate-none" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </Command.Loading>
                )}
                {/* Mid-word ("bell sch") the meeting search finds nothing but suggestions do: stay quiet then. */}
                {live.status === 'done' && live.results.meetings.length === 0 && suggestions.length === 0 && (
                  <p className={cn('px-5 py-2.5 text-sm', GOLD_TEXT)}>
                    No meetings mention “{trimmed}”. Try a shorter or different word.
                  </p>
                )}
                {live.status === 'error' && (
                  <p role="alert" className={cn('px-5 py-2.5 text-sm', GOLD_TEXT)}>
                    Couldn’t load meetings right now. You can still search all meetings above.
                  </p>
                )}
                {trimmed.length < MIN_LIVE_QUERY && (
                  <p className={cn('px-5 py-2.5 text-sm', GOLD_TEXT)}>Keep typing to see matching meetings.</p>
                )}
              </>
            ) : (
              <>
                {recentSearches.length > 0 && (
                  <Command.Group heading="Recent" className={groupClass}>
                    {recentSearches.map((text) => (
                      <Command.Item
                        key={text}
                        value={`recent ${text}`}
                        onSelect={() => searchFor(text)}
                        className={itemClass}
                      >
                        <History aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{text}</span>
                      </Command.Item>
                    ))}
                    <Command.Item
                      value="clear recent searches"
                      onSelect={clearRecentSearches}
                      className={cn(itemClass, 'text-muted-foreground hover:text-destructive data-[selected=true]:text-destructive')}
                    >
                      <X aria-hidden="true" />
                      <span className="flex-1">Clear recent searches</span>
                    </Command.Item>
                  </Command.Group>
                )}

                {/* Starter ideas for first-time visitors only. */}
                {!hasSearched && (
                  <Command.Group heading="Try searching" className={groupClass}>
                    {SUGGESTED_SEARCHES.map((text) => (
                      <Command.Item
                        key={text}
                        value={`suggested ${text}`}
                        onSelect={() => searchFor(text)}
                        className={itemClass}
                      >
                        <Sparkles aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{text}</span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
              </>
            )}

            <Command.Group heading="Go to" className={groupClass}>
              {[{ href: '/search', label: 'Search' }, ...links].map((link) => (
                <Command.Item
                  key={link.href}
                  value={`go ${link.label}`}
                  onSelect={() => run(() => router.push(link.href))}
                  className={itemClass}
                >
                  <ArrowRight aria-hidden="true" />
                  <span className="flex-1">{link.label}</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Display" className={groupClass}>
              <Command.Item
                value="theme toggle dark light mode"
                onSelect={() => run(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'))}
                className={itemClass}
              >
                {resolvedTheme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                <span className="flex-1">
                  Switch to {resolvedTheme === 'dark' ? 'light' : 'dark'} mode
                </span>
              </Command.Item>
              <Command.Item
                value="navigation bar labels names icons only"
                onSelect={() => run(() => setNavLabelMode(navLabelMode === 'labels' ? 'icons' : 'labels'))}
                className={itemClass}
              >
                <PanelTop aria-hidden="true" />
                <span className="flex-1">
                  {navLabelMode === 'labels'
                    ? 'Show icons only in the navigation bar'
                    : 'Show names in the navigation bar'}
                </span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

/** A live meeting result: date block, title, and the best-matching passage. */
function MeetingItem({
  meeting,
  stale,
  onSelect,
}: {
  meeting: SearchResultMeeting
  stale: boolean
  onSelect: () => void
}) {
  const date = docketDate(meeting.meeting_date)
  const hit = meeting.hits[0]

  return (
    <Command.Item
      value={`${MEETING_PREFIX}${meeting.id}`}
      onSelect={onSelect}
      className={cn(
        'flex cursor-default select-none items-start gap-3 rounded-md px-3 py-2.5 outline-none transition-opacity data-[selected=true]:bg-secondary',
        stale && 'opacity-60'
      )}
    >
      <span className="flex w-11 shrink-0 flex-col items-center rounded-md border border-border bg-background py-1 font-mono leading-none tabular-nums">
        <span className="text-[9.5px] tracking-[0.08em] text-muted-foreground">{date.month}</span>
        <span className="mt-0.5 text-[15px] font-semibold text-foreground">{date.day}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-sm font-semibold text-foreground">{meeting.title}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{date.year}</span>
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
          {hit ? (
            hit.segments.length > 0 ? (
              <Snippet segments={withContinuation(hit.segments)} />
            ) : (
              hit.label
            )
          ) : (
            meeting.body
          )}
        </span>
        <span className="mt-0.5 block truncate font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
          {meeting.body} · {meeting.hitCount} match{meeting.hitCount === 1 ? '' : 'es'}
        </span>
      </span>
    </Command.Item>
  )
}
