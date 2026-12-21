'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { addRecentSearch, parseRecentSearches } from '@/lib/recent-searches'

/**
 * Searches run from the command palette, newest first. A per-device
 * convenience, so it lives in localStorage rather than the profile.
 */
const STORAGE_KEY = 'civic-cycle:recent-searches'
const CHANGE_EVENT = 'civic-cycle:recent-searches-change'

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function write(list: string[]) {
  try {
    if (list.length === 0) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Storage blocked (private mode etc.) — recent searches simply aren't kept.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(CHANGE_EVENT, onChange)
  }
}

export function rememberSearch(query: string) {
  write(addRecentSearch(parseRecentSearches(readRaw()), query))
}

export function clearRecentSearches() {
  write([])
}

export function useRecentSearches(): string[] {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null)
  return useMemo(() => parseRecentSearches(raw), [raw])
}
