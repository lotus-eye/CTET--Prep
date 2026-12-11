import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { importPackText, type ImportReport } from './importPack'
import { getSettings } from './settings'

export interface CatalogEntry {
  packId: string
  version: number
  title: string
  url: string
  paper?: string
  questionCount?: number
  updatedAt?: string
  description?: string
}

interface CatalogState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  base: string
  packs: CatalogEntry[]
  error?: string
}

let state: CatalogState = { status: 'idle', base: '', packs: [] }
let checkedAt = 0
const listeners = new Set<() => void>()

function set(next: CatalogState) {
  state = next
  listeners.forEach((l) => l())
}

export function useCatalog(): CatalogState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

/** Load the list of packs published with the app. */
export async function checkCatalog(): Promise<void> {
  if (state.status === 'loading') return
  checkedAt = Date.now()
  set({ ...state, status: 'loading', error: undefined })
  try {
    if (!navigator.onLine) throw new Error('You are offline. Connect to the internet to get new packs.')
    const url = new URL(getSettings().catalogUrl, location.href)
    url.searchParams.set('t', String(Date.now()))
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error(`Could not load the pack list (HTTP ${res.status}).`)
    const data = await res.json()
    const packs: CatalogEntry[] = Array.isArray(data) ? data : data.packs
    if (!Array.isArray(packs)) throw new Error('The pack list has an unexpected format.')
    set({ status: 'ready', base: url.href, packs })
  } catch (e) {
    const raw = (e as Error).message
    set({ ...state, status: 'error', error: raw === 'Failed to fetch' ? 'Could not reach the pack list. Check your internet connection.' : raw })
  }
}

/** Check on start, when the connection returns, and when the app is reopened after an hour. */
export function initCatalog() {
  const maybe = () => {
    if (navigator.onLine && document.visibilityState === 'visible' && Date.now() - checkedAt > 60 * 60 * 1000) {
      void checkCatalog()
    }
  }
  maybe()
  document.addEventListener('visibilitychange', maybe)
  window.addEventListener('online', () => void (state.status === 'ready' ? maybe() : checkCatalog()))
}

export async function downloadPack(entry: CatalogEntry): Promise<ImportReport> {
  try {
    const res = await fetch(new URL(entry.url, state.base || location.href), { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await importPackText(await res.text(), entry.title)
  } catch (e) {
    return {
      status: 'failed',
      title: entry.title,
      added: 0,
      updated: 0,
      removed: 0,
      skipped: [],
      message: `"${entry.title}" could not be downloaded (${(e as Error).message}). Check your connection and try again.`,
    }
  }
}

/* ---------- "Later" on the home screen card ---------- */
const LATER_KEY = 'ctet-packs-later'
const entryKey = (e: CatalogEntry) => `${e.packId}@${e.version}`

function readLater(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LATER_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

let later = readLater()

export function postpone(entries: CatalogEntry[]) {
  later = entries.map(entryKey)
  try {
    localStorage.setItem(LATER_KEY, JSON.stringify(later))
  } catch {
    /* storage unavailable: forget after closing */
  }
  set({ ...state })
}

export const isPostponed = (e: CatalogEntry) => later.includes(entryKey(e))

type PendingPack = CatalogEntry & { kind: 'new' | 'update' }

/** Packs on the list that are not installed yet, or have a newer version. */
export function usePendingPacks(): PendingPack[] {
  const { packs } = useCatalog()
  const installed = useLiveQuery(() => db.packs.toArray(), [])
  if (!installed) return []
  const have = new Map(installed.map((p) => [p.packId, p.version]))
  return packs.flatMap((e): PendingPack[] => {
    const v = have.get(e.packId)
    if (v === undefined) return [{ ...e, kind: 'new' }]
    return v < e.version ? [{ ...e, kind: 'update' }] : []
  })
}
