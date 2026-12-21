'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  SEARCH_SOURCE_LABELS,
  SEARCH_SOURCE_TYPES,
  type SearchSort,
  type SearchSourceType,
} from '@/lib/search-snippet'

interface SearchControlsProps {
  sort: SearchSort
  sources: SearchSourceType[]
}

const chip =
  'rounded-full border px-3 py-1 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const chipOn = 'border-primary bg-primary text-primary-foreground'
const chipOff = 'border-border text-muted-foreground hover:bg-secondary hover:text-foreground'

/** Sort toggle and "search in" source chips. State lives in the URL. */
export function SearchControls({ sort, sources }: SearchControlsProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const selected = new Set(sources)

  const navigate = (update: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString())
    update(params)
    params.delete('page')
    router.push(`/search?${params.toString()}`)
  }

  const setSort = (next: SearchSort) =>
    navigate((params) => {
      if (next === 'relevance') params.delete('sort')
      else params.set('sort', next)
    })

  const toggleSource = (source: SearchSourceType) =>
    navigate((params) => {
      const next = new Set(selected)
      if (next.has(source)) next.delete(source)
      else next.add(source)
      params.delete('source')
      for (const value of next) params.append('source', value)
    })

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div role="group" aria-label="Sort results" className="flex items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">Sort:</span>
        {(['relevance', 'date'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={sort === value}
            onClick={() => setSort(value)}
            className={cn(chip, sort === value ? chipOn : chipOff)}
          >
            {value === 'relevance' ? 'Best match' : 'Newest'}
          </button>
        ))}
      </div>

      <div role="group" aria-label="Search in" className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">Search in:</span>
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
    </div>
  )
}
