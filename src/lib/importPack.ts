import { db, requestPersistence, type PackRow, type QuestionRow } from '../db/db'
import { describeIssues, packHeaderSchema, questionSchema, SCHEMA_VERSION } from '../schema/pack'

export interface SkippedQuestion {
  index: number
  id?: string
  reason: string
}

export interface ImportReport {
  status: 'imported' | 'updated' | 'ignored' | 'failed'
  fileName?: string
  packId?: string
  title?: string
  version?: number
  added: number
  updated: number
  removed: number
  skipped: SkippedQuestion[]
  message: string
}

function failed(message: string, fileName?: string): ImportReport {
  return { status: 'failed', fileName, added: 0, updated: 0, removed: 0, skipped: [], message }
}

/**
 * Validate a pack file and merge it into the database.
 * Bad questions are skipped one by one; the rest of the pack still imports.
 */
export async function importPackText(text: string, fileName?: string): Promise<ImportReport> {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''))
  } catch (e) {
    return failed(`This is not a valid JSON file (${(e as Error).message}).`, fileName)
  }

  if (raw && typeof raw === 'object' && 'schemaVersion' in raw) {
    const v = (raw as { schemaVersion: unknown }).schemaVersion
    if (typeof v === 'number' && v > SCHEMA_VERSION) {
      return failed(`This pack uses format version ${v}. Update the app to open it.`, fileName)
    }
  }

  const header = packHeaderSchema.safeParse(raw)
  if (!header.success) {
    return failed(`This is not a CTET pack file: ${describeIssues(header.error)}.`, fileName)
  }
  const pack = header.data

  const existing = await db.packs.get(pack.packId)
  if (existing && existing.version >= pack.version) {
    return {
      status: 'ignored',
      fileName,
      packId: pack.packId,
      title: pack.title,
      version: pack.version,
      added: 0,
      updated: 0,
      removed: 0,
      skipped: [],
      message: `You already have version ${existing.version} of "${existing.title}". Nothing changed.`,
    }
  }

  const skipped: SkippedQuestion[] = []
  const valid: QuestionRow[] = []
  const seen = new Set<string>()

  pack.questions.forEach((q, index) => {
    const parsed = questionSchema.safeParse(q)
    const id = (q as { id?: unknown })?.id
    const idText = typeof id === 'string' ? id : undefined
    if (!parsed.success) {
      skipped.push({ index, id: idText, reason: describeIssues(parsed.error) })
      return
    }
    const qq = parsed.data
    if (seen.has(qq.id)) {
      skipped.push({ index, id: qq.id, reason: 'duplicate id inside this file' })
      return
    }
    let passage
    if (qq.passageId) {
      passage = pack.passages?.[qq.passageId]
      if (!passage) {
        skipped.push({ index, id: qq.id, reason: `passage '${qq.passageId}' is not in the pack's passages` })
        return
      }
    }
    seen.add(qq.id)
    valid.push({ ...qq, packId: pack.packId, order: index, passage })
  })

  // Ids that already belong to a different pack are skipped, so one pack can never overwrite another.
  const clashes = await db.questions.bulkGet(valid.map((q) => q.id))
  const toWrite: QuestionRow[] = []
  let updated = 0
  valid.forEach((q, i) => {
    const other = clashes[i]
    if (other && other.packId !== pack.packId) {
      skipped.push({ index: q.order, id: q.id, reason: `id already used by pack '${other.packId}'` })
    } else {
      if (other) updated++
      toWrite.push(q)
    }
  })
  skipped.sort((a, b) => a.index - b.index)

  if (toWrite.length === 0) {
    return {
      status: 'failed',
      fileName,
      packId: pack.packId,
      title: pack.title,
      version: pack.version,
      added: 0,
      updated: 0,
      removed: 0,
      skipped,
      message: 'No question in this file could be imported.',
    }
  }

  let removed = 0
  await db.transaction('rw', db.packs, db.questions, async () => {
    const keepIds = new Set(toWrite.map((q) => q.id))
    const oldIds = (await db.questions.where('packId').equals(pack.packId).primaryKeys()) as string[]
    const gone = oldIds.filter((id) => !keepIds.has(id))
    removed = gone.length
    await db.questions.bulkDelete(gone)
    await db.questions.bulkPut(toWrite)
    const row: PackRow = {
      packId: pack.packId,
      version: pack.version,
      title: pack.title,
      paper: pack.paper,
      source: pack.source,
      exam: pack.exam,
      description: pack.description,
      createdAt: pack.createdAt,
      questionCount: toWrite.length,
      importedAt: Date.now(),
    }
    await db.packs.put(row)
  })

  void requestPersistence()

  const added = toWrite.length - updated
  return {
    status: existing ? 'updated' : 'imported',
    fileName,
    packId: pack.packId,
    title: pack.title,
    version: pack.version,
    added,
    updated,
    removed,
    skipped,
    message: existing
      ? `Updated "${pack.title}" to version ${pack.version}.`
      : `Added "${pack.title}" with ${toWrite.length} questions.`,
  }
}

export async function importPackFile(file: File): Promise<ImportReport> {
  if (file.size > 20 * 1024 * 1024) return failed('File is larger than 20 MB.', file.name)
  return importPackText(await file.text(), file.name)
}

/** Files shared into the app from WhatsApp etc. are parked by the service worker in this cache. */
export const SHARE_INBOX = 'share-inbox'

export async function drainShareInbox(): Promise<ImportReport[]> {
  if (!('caches' in window)) return []
  const cache = await caches.open(SHARE_INBOX)
  const keys = await cache.keys()
  const reports: ImportReport[] = []
  for (const req of keys) {
    const res = await cache.match(req)
    if (res) {
      const name = decodeURIComponent(res.headers.get('X-File-Name') || 'shared file')
      reports.push(await importPackText(await res.text(), name))
    }
    await cache.delete(req)
  }
  return reports
}

export interface CatalogEntry {
  packId: string
  version: number
  title: string
  url: string
  questionCount?: number
  updatedAt?: string
  description?: string
}

export async function fetchCatalog(catalogUrl: string): Promise<{ base: string; packs: CatalogEntry[] }> {
  const url = new URL(catalogUrl, location.href)
  url.searchParams.set('t', String(Date.now()))
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Could not load the pack list (HTTP ${res.status}).`)
  const data = await res.json()
  const packs: CatalogEntry[] = Array.isArray(data) ? data : data.packs
  if (!Array.isArray(packs)) throw new Error('The pack list has an unexpected format.')
  return { base: url.href, packs }
}

export async function downloadCatalogPack(entry: CatalogEntry, base: string): Promise<ImportReport> {
  const res = await fetch(new URL(entry.url, base), { cache: 'no-store' })
  if (!res.ok) return failed(`Download failed (HTTP ${res.status}).`, entry.url)
  return importPackText(await res.text(), entry.url)
}
