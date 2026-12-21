'use client'

import { useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { AMBER_CTA } from '@/components/record/accent'
import { rememberSearch } from '@/hooks/use-recent-searches'

interface SearchBarProps {
  initialQuery?: string
  placeholder?: string
  className?: string
  districtId?: string
}

export function SearchBar({
  initialQuery = '',
  placeholder = 'Search meetings...',
  className = '',
  districtId,
}: SearchBarProps) {
  const [query, setQuery] = useState(initialQuery)
  const [syncedQuery, setSyncedQuery] = useState(initialQuery)
  const router = useRouter()

  // Navigating /search?q=budget → ?q=budget overview (from the ⌘K menu, say) keeps
  // this component mounted, so follow the URL's query when it changes.
  if (initialQuery !== syncedQuery) {
    setSyncedQuery(initialQuery)
    setQuery(initialQuery)
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (query.trim()) {
      rememberSearch(query.trim())
      const params = new URLSearchParams({ q: query.trim() })
      if (districtId) params.set('districtId', districtId)
      router.push(`/search?${params.toString()}`)
    }
  }

  return (
    <form onSubmit={handleSubmit} className={`flex gap-2 ${className}`}>
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-10"
        />
      </div>
      <Button type="submit" disabled={!query.trim()} className={AMBER_CTA}>
        Search
      </Button>
    </form>
  )
}
