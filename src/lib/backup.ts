import { db, type DailyRow, type FlagRow, type ProgressRow } from '../db/db'
import { getSettings, updateSettings, type Settings } from './settings'

interface BackupFile {
  kind: 'ctet-prep-backup'
  backupVersion: 1
  createdAt: string
  settings: Settings
  packs: { packId: string; version: number; title: string }[]
  progress: ProgressRow[]
  flags: FlagRow[]
  daily: DailyRow[]
}

export async function buildBackup(): Promise<{ blob: Blob; fileName: string }> {
  const data: BackupFile = {
    kind: 'ctet-prep-backup',
    backupVersion: 1,
    createdAt: new Date().toISOString(),
    settings: getSettings(),
    packs: (await db.packs.toArray()).map((p) => ({ packId: p.packId, version: p.version, title: p.title })),
    progress: await db.progress.toArray(),
    flags: await db.flags.toArray(),
    daily: await db.daily.toArray(),
  }
  const stamp = data.createdAt.slice(0, 10)
  return {
    blob: new Blob([JSON.stringify(data)], { type: 'application/json' }),
    fileName: `ctet-backup-${stamp}.json`,
  }
}

/** Share the backup (WhatsApp, Drive...) where the phone supports it, else download it. */
export async function exportBackup(): Promise<'shared' | 'downloaded'> {
  const { blob, fileName } = await buildBackup()
  const file = new File([blob], fileName, { type: 'application/json' })
  updateSettings({ lastBackupAt: Date.now() })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'CTET Prep backup' })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'downloaded'
}

/** Merge a backup into the current data. For each question the record with more attempts wins. */
export async function restoreBackup(text: string): Promise<string> {
  let data: BackupFile
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This is not a valid backup file.')
  }
  if (data?.kind !== 'ctet-prep-backup') throw new Error('This file is not a CTET Prep backup.')

  await db.transaction('rw', db.progress, db.flags, db.daily, async () => {
    const existing = await db.progress.bulkGet(data.progress.map((p) => p.questionId))
    const merged = data.progress.filter((p, i) => !existing[i] || existing[i]!.attempts <= p.attempts)
    await db.progress.bulkPut(merged)
    await db.flags.bulkPut(data.flags ?? [])
    const days = await db.daily.bulkGet((data.daily ?? []).map((d) => d.date))
    await db.daily.bulkPut((data.daily ?? []).filter((d, i) => !days[i] || days[i]!.answered <= d.answered))
  })
  if (data.settings) updateSettings({ ...data.settings, lastBackupAt: Date.now() })

  const have = new Set((await db.packs.toArray()).map((p) => p.packId))
  const missing = (data.packs ?? []).filter((p) => !have.has(p.packId))
  return missing.length
    ? `Progress restored. Re-import these packs to see their questions: ${missing.map((p) => p.title).join(', ')}.`
    : 'Progress restored.'
}
