import { useSyncExternalStore } from 'react'
import { db, dropOldLanguageQuestions } from '../db/db'
import { importPackText } from './importPack'

const CATALOG_URL = './packs/catalog.json'
/** Papers the person removed; they are not downloaded again by themselves. */
const REMOVED_KEY = 'ctet-removed-papers'
const RECHECK_MS = 10 * 60 * 1000

interface CatalogEntry {
  packId: string
  version: number
  url: string
}

let status: 'busy' | 'idle' = 'busy'
let checkedAt = 0
let running: Promise<void> | null = null
const listeners = new Set<() => void>()

function notify(next: typeof status) {
  status = next
  listeners.forEach((l) => l())
}

export function usePaperSync() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => status,
  )
}

export function removedPapers(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(REMOVED_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function saveRemoved(ids: string[]) {
  try {
    localStorage.setItem(REMOVED_KEY, JSON.stringify(ids))
  } catch {
    /* storage unavailable */
  }
}

export async function removePaper(packId: string) {
  saveRemoved([...new Set([...removedPapers(), packId])])
  await db.transaction('rw', db.packs, db.questions, async () => {
    await db.questions.where('packId').equals(packId).delete()
    await db.packs.delete(packId)
  })
}

export function restoreRemovedPapers() {
  saveRemoved([])
  return syncPapers()
}

/** An earlier version remembered a removed practice test with its own key. */
async function migrateRemoved() {
  try {
    if (localStorage.getItem('ctet-default-pack') !== '1') return
    const id = 'ctet-feb-2026-p2-model'
    if (!(await db.packs.get(id))) saveRemoved([...new Set([...removedPapers(), id])])
    localStorage.removeItem('ctet-default-pack')
  } catch {
    /* storage unavailable */
  }
}

async function sync() {
  await dropOldLanguageQuestions()
  await migrateRemoved()
  const base = new URL(CATALOG_URL, location.href)
  const listUrl = new URL(base)
  listUrl.searchParams.set('t', String(Date.now()))
  const res = await fetch(listUrl, { cache: 'no-store', signal: AbortSignal.timeout?.(20000) })
  if (!res.ok) return
  const entries: CatalogEntry[] = (await res.json()).packs ?? []
  checkedAt = Date.now()
  const removed = new Set(removedPapers())
  for (const e of entries) {
    const have = await db.packs.get(e.packId)
    if (have ? have.version >= e.version : removed.has(e.packId)) continue
    try {
      const file = await fetch(new URL(e.url, base), { cache: 'no-store', signal: AbortSignal.timeout?.(30000) })
      if (file.ok) await importPackText(await file.text())
    } catch {
      checkedAt = 0 // try this one again at the next chance
    }
  }
}

/** Add new papers published with the app, and newer versions of the ones already here. */
export function syncPapers(): Promise<void> {
  running ??= (async () => {
    notify('busy')
    try {
      await sync()
    } catch {
      /* offline: tried again when the connection returns */
    } finally {
      running = null
      notify('idle')
    }
  })()
  return running
}

/** Check on start, when the connection returns, and when the app is reopened. */
export function initPapers() {
  void syncPapers()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - checkedAt > RECHECK_MS) void syncPapers()
  })
  window.addEventListener('online', () => void syncPapers())
}
