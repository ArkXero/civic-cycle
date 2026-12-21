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
