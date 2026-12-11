import { db, type DailyRow, type FlagRow, type ProgressRow, type SessionRow } from '../db/db'
import type { Passage } from '../schema/pack'
import { importPack } from './importPack'
import { DEFAULT_SETTINGS, getSettings, updateSettings, type Settings } from './settings'

export const BACKUP_KIND = 'ctet-prep-backup'
const BACKUP_VERSION = 2

/**
 * Version 2 holds everything needed to continue on another device, including the packs.
 * Version 1 files (no questions or sessions) can still be restored.
 */
interface BackupFile {
  kind: typeof BACKUP_KIND
  backupVersion: number
  createdAt: string
  settings?: Partial<Settings>
  packs?: { packId: string; version: number; title: string; questions?: unknown[] }[]
  progress: ProgressRow[]
  sessions?: SessionRow[]
  flags?: FlagRow[]
  daily?: DailyRow[]
}

/** Turn installed packs back into pack files, so restoring goes through the normal import checks. */
async function packFiles() {
  const out = []
  for (const { questionCount: _c, importedAt: _i, ...head } of await db.packs.toArray()) {
    const passages: Record<string, Passage> = {}
    const rows = await db.questions.where('packId').equals(head.packId).sortBy('order')
    const questions = rows.map(({ packId: _p, order: _o, passage, ...q }) => {
      if (q.passageId && passage) passages[q.passageId] = passage
      return q
    })
    out.push({ schemaVersion: 1, ...head, passages, questions })
  }
  return out
}

async function backupText(): Promise<string> {
  const data: BackupFile = {
    kind: BACKUP_KIND,
    backupVersion: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    settings: getSettings(),
    packs: await packFiles(),
    progress: await db.progress.toArray(),
    sessions: await db.sessions.toArray(),
    flags: await db.flags.toArray(),
    daily: await db.daily.toArray(),
  }
  return JSON.stringify(data)
}

const fileStem = () => `ctet-progress-${new Date().toISOString().slice(0, 10)}`

// Phones refuse to share .json files from a web page, so a shared backup is a .txt file.
const shareFile = (text: string) => new File([text], `${fileStem()}.txt`, { type: 'text/plain' })

export function canShareFiles(): boolean {
  try {
    return !!navigator.canShare?.({ files: [shareFile('test')] })
  } catch {
    return false
  }
}

/** Open the phone's share sheet (WhatsApp, Drive, email...). Returns false if it was closed. */
export async function shareBackup(): Promise<boolean> {
  try {
    await navigator.share({ files: [shareFile(await backupText())], title: 'CTET Prep progress' })
  } catch (e) {
    if ((e as Error).name === 'AbortError') return false
    throw e
  }
  updateSettings({ lastBackupAt: Date.now() })
  return true
}

export async function downloadBackup(): Promise<void> {
  const url = URL.createObjectURL(new Blob([await backupText()], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${fileStem()}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  updateSettings({ lastBackupAt: Date.now() })
}

/** Cheap test, so a backup picked on the Packs screen or shared into the app is also recognised. */
export function isBackup(text: string): boolean {
  return /"kind"\s*:\s*"ctet-prep-backup"/.test(text.slice(0, 500))
}

/** The record with more answers wins; a star on either device is kept. */
function mergeProgress(a: ProgressRow, b: ProgressRow): ProgressRow {
  const newer = b.attempts > a.attempts || (b.attempts === a.attempts && b.lastAnsweredAt > a.lastAnsweredAt) ? b : a
  return { ...newer, starred: a.starred || b.starred ? 1 : 0 }
}

/** Keep only known settings of the right type. The pack address stays this device's own. */
function cleanSettings(s: Partial<Settings>): Partial<Settings> {
  const out: Record<string, unknown> = {}
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (k === 'catalogUrl' || k === 'lastBackupAt') continue
    const v = (s as Record<string, unknown>)[k]
    if (typeof v === typeof def) out[k] = v
  }
  return out as Partial<Settings>
}

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v : [])

/** Merge a backup into this device. Nothing already here is lost, so restoring twice is harmless. */
export async function restoreBackup(text: string): Promise<string> {
  let data: BackupFile
  try {
    data = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new Error('This is not a valid backup file.')
  }
  if (data?.kind !== BACKUP_KIND || !Array.isArray(data.progress)) {
    throw new Error('This file is not a CTET Prep backup.')
  }
  if (data.backupVersion > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of the app. Update this app first, then try again.')
  }

  const progress = data.progress.filter((p) => typeof p?.questionId === 'string' && typeof p.attempts === 'number')
  const sessions = list<SessionRow>(data.sessions).filter((s) => s?.id && Array.isArray(s.questionIds) && s.answers)
  const daily = list<DailyRow>(data.daily).filter((d) => typeof d?.date === 'string')
  const flags = list<FlagRow>(data.flags).filter((f) => typeof f?.questionId === 'string')

  for (const pack of list<{ questions?: unknown[] }>(data.packs)) {
    if (pack?.questions) await importPack(pack)
  }

  const fresh = (await db.progress.count()) === 0
  await db.transaction('rw', db.progress, db.sessions, db.flags, db.daily, async () => {
    const mine = await db.progress.bulkGet(progress.map((p) => p.questionId))
    await db.progress.bulkPut(progress.map((p, i) => (mine[i] ? mergeProgress(mine[i], p) : p)))
    const mySessions = await db.sessions.bulkGet(sessions.map((s) => s.id))
    await db.sessions.bulkPut(sessions.filter((s, i) => !mySessions[i] || mySessions[i].updatedAt < s.updatedAt))
    const myFlags = await db.flags.bulkGet(flags.map((f) => f.questionId))
    await db.flags.bulkPut(flags.filter((f, i) => !myFlags[i] || myFlags[i].createdAt <= f.createdAt))
    const days = await db.daily.bulkGet(daily.map((d) => d.date))
    await db.daily.bulkPut(daily.filter((d, i) => !days[i] || days[i].answered <= d.answered))
  })
  // Copy preferences only onto a device that has not been used yet.
  if (fresh && data.settings) updateSettings(cleanSettings(data.settings))

  const have = new Set((await db.packs.toArray()).map((p) => p.packId))
  const missing = list<{ packId: string; title: string }>(data.packs).filter((p) => !have.has(p.packId))
  const done = `Progress restored: ${progress.filter((p) => p.attempts > 0).length} questions answered.`
  return missing.length ? `${done} Add these packs to see their questions: ${missing.map((p) => p.title).join(', ')}.` : done
}

/** A readable list of the questions reported with "Report a problem". */
export async function reportsText(): Promise<string> {
  const flags = await db.flags.toArray()
  const qs = await db.questions.bulkGet(flags.map((f) => f.questionId))
  const reason = { 'wrong-answer': 'Wrong answer', 'bad-explanation': 'Bad explanation', typo: 'Typo', other: 'Other' }
  return flags
    .map((f, i) => [f.questionId, `${reason[f.reason] ?? f.reason}${f.note ? `: ${f.note}` : ''}`, qs[i]?.question].filter(Boolean).join('\n'))
    .join('\n\n')
}
