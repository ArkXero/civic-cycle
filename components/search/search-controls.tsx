'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  SEARCH_SOURCE_LABELS,
  SEARCH_SOURCE_TYPES,
  type SearchSort,
  type SearchSourceType,
} from '@/lib/search-snippet'

const chip =
  'rounded-full border px-3 py-1 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const chipOn = 'border-primary bg-primary text-primary-foreground'
const chipOff = 'border-border text-muted-foreground hover:bg-secondary hover:text-foreground'

/** Push a change to the search URL, returning to the first page. */
function useSearchNavigate() {
  const router = useRouter()
  const searchParams = useSearchParams()
  return (update: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString())
    update(params)
    params.delete('page')
    router.push(`/search?${params.toString()}`)
  }
}

/** "Search in" source chips. State lives in the URL. */
export function SearchControls({ sources }: { sources: SearchSourceType[] }) {
  const navigate = useSearchNavigate()
  const selected = new Set(sources)

  const toggleSource = (source: SearchSourceType) =>
    navigate((params) => {
      const next = new Set(selected)
      if (next.has(source)) next.delete(source)
      else next.add(source)
      params.delete('source')
      for (const value of next) params.append('source', value)
    })

  return (
    <div role="group" aria-label="Search in" className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm font-medium text-muted-foreground">Search in</span>
      <button
        type="button"
        aria-pressed={selected.size === 0}
        onClick={() => navigate((params) => params.delete('source'))}
        className={cn(chip, selected.size === 0 ? chipOn : chipOff)}
      >
        Everything
      </button>
      {SEARCH_SOURCE_TYPES.map((source) => (
        <button
          key={source}
          type="button"
          aria-pressed={selected.has(source)}
          onClick={() => toggleSource(source)}
          className={cn(chip, selected.has(source) ? chipOn : chipOff)}
        >
          {SEARCH_SOURCE_LABELS[source]}
        </button>
      ))}
    </div>
  )
}

/** Best match / Newest, as a compact segmented control beside the result count. */
export function SearchSortToggle({ sort }: { sort: SearchSort }) {
  const navigate = useSearchNavigate()

  const setSort = (next: SearchSort) =>
    navigate((params) => {
      if (next === 'relevance') params.delete('sort')
      else params.set('sort', next)
    })

  return (
    <div role="group" aria-label="Sort results" className="inline-flex rounded-md border border-border p-0.5">
      {(['relevance', 'date'] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={sort === value}
          onClick={() => setSort(value)}
          className={cn(
            'rounded-[5px] px-2.5 py-1 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            sort === value
              ? 'bg-secondary font-medium text-foreground'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {value === 'relevance' ? 'Best match' : 'Newest'}
        </button>
      ))}
    </div>
  )
}
