'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { SearchResults } from '@/components/search/search-results'
import type { SearchResultMeeting } from '@/types'
import type { SearchSort } from '@/lib/search-snippet'

interface SearchResultsClientProps {
  initialResults: SearchResultMeeting[]
  initialQuery: string
  initialPage: number
  initialTotalPages: number
  initialTotalCount: number
  sort: SearchSort
}

export function SearchResultsClient({
  initialResults,
  initialQuery,
  initialPage,
  initialTotalPages,
  initialTotalCount,
  sort
}: SearchResultsClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('page', String(newPage))
    router.push(`/search?${params.toString()}`)
  }

  return (
    <SearchResults
      results={initialResults}
      query={initialQuery}
      currentPage={initialPage}
      totalPages={initialTotalPages}
      totalCount={initialTotalCount}
      sort={sort}
      onPageChange={handlePageChange}
    />
  )
}
