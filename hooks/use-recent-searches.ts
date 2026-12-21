'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { addRecentSearch, hasSearchedBefore, parseRecentSearches } from '@/lib/recent-searches'

/**
 * Searches run from the command palette or search page, newest first. A per-device
 * convenience, so it lives in localStorage rather than the profile.
 */
const STORAGE_KEY = 'civic-cycle:recent-searches'
const SEARCHED_KEY = 'civic-cycle:has-searched'
const CHANGE_EVENT = 'civic-cycle:recent-searches-change'

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const readRaw = () => read(STORAGE_KEY)
const readHasSearched = () => hasSearchedBefore(read(SEARCHED_KEY), read(STORAGE_KEY))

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
    if (event.key === STORAGE_KEY || event.key === SEARCHED_KEY) onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(CHANGE_EVENT, onChange)
  }
}

function markSearched() {
  try {
    window.localStorage.setItem(SEARCHED_KEY, '1')
  } catch {
    // Storage blocked: the starter suggestions just keep showing.
  }
}

export function rememberSearch(query: string) {
  markSearched()
  write(addRecentSearch(parseRecentSearches(readRaw()), query))
}

export function clearRecentSearches() {
  // Only someone who has searched has history to clear; keep the starters hidden.
  markSearched()
  write([])
}

export function useRecentSearches(): string[] {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null)
  return useMemo(() => parseRecentSearches(raw), [raw])
}

/** True once this browser has run any search; never resets, even when history is cleared. */
export function useHasSearched(): boolean {
  return useSyncExternalStore(subscribe, readHasSearched, () => false)
}
