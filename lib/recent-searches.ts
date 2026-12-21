export const MAX_RECENT_SEARCHES = 5

/** Put a query at the front of the recent list, without duplicates (case-insensitive). */
export function addRecentSearch(list: string[], query: string): string[] {
  const trimmed = query.trim().replace(/\s+/g, ' ')
  if (!trimmed) return list
  const key = trimmed.toLowerCase()
  return [trimmed, ...list.filter((item) => item.toLowerCase() !== key)].slice(0, MAX_RECENT_SEARCHES)
}

/** Read a stored recent-search list, ignoring anything malformed. */
export function parseRecentSearches(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

/**
 * Whether this browser has ever run a search. The marker outlives clearing the
 * recent list; a non-empty recent list also counts, for history saved before
 * the marker existed.
 */
export function hasSearchedBefore(marker: string | null, recentRaw: string | null): boolean {
  return marker === '1' || parseRecentSearches(recentRaw).length > 0
}
