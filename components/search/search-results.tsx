'use client'

import { SearchResultCard } from '@/components/search/search-result-card'
import { PaginationControls } from '@/components/meetings/pagination-controls'
import { SearchX } from 'lucide-react'
import { SearchSortToggle } from '@/components/search/search-controls'
import type { SearchSort } from '@/lib/search-snippet'
import type { SearchResultMeeting } from '@/types'

interface SearchResultsProps {
  results: SearchResultMeeting[]
  query: string
  currentPage: number
  totalPages: number
  totalCount: number
  sort: SearchSort
  onPageChange?: (page: number) => void
}

export function SearchResults({
  results,
  query,
  currentPage,
  totalPages,
  totalCount,
  sort,
  onPageChange
}: SearchResultsProps) {
  if (results.length === 0) {
    return (
      <div className="text-center py-12">
        <SearchX className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <h3 className="text-lg font-medium text-foreground mb-2">No results found</h3>
        <p className="text-muted-foreground">
          No meetings found matching &quot;{query}&quot;. Try different keywords, fewer filters, or searching everything.
        </p>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <span className="font-semibold tabular-nums text-foreground">{totalCount.toLocaleString()}</span>{' '}
          meeting{totalCount !== 1 ? 's' : ''} mention &ldquo;{query}&rdquo;
        </p>
        <SearchSortToggle sort={sort} />
      </div>

      <div className="border-t-2 border-rule">
        {results.map((meeting) => (
          <SearchResultCard key={meeting.id} meeting={meeting} />
        ))}
      </div>

      {totalPages > 1 && (
        <PaginationControls
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={onPageChange}
        />
      )}
    </div>
  )
}
