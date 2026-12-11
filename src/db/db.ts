import Dexie, { type Table } from 'dexie'
import type { Passage, Question } from '../schema/pack'

export interface PackRow {
  packId: string
  version: number
  title: string
  paper: 'I' | 'II' | 'both'
  source: string
  exam?: string
  description?: string
  createdAt?: string
  questionCount: number
  importedAt: number
}

export interface QuestionRow extends Question {
  packId: string
  /** Position inside the pack, used for "practise in printed order". */
  order: number
  /** Copied from the pack's passages map so a question is self-contained. */
  passage?: Passage
}

export interface ProgressRow {
  questionId: string
  attempts: number
  correct: number
  wrongCount: number
  correctStreak: number
  lastResult: 'right' | 'wrong'
  /** Option picked most recently. Missing on answers saved by older app versions. */
  lastChosen?: string
  lastAnsweredAt: number
  /** 0 / 1 because IndexedDB cannot index booleans. */
  inMistakes: 0 | 1
  starred: 0 | 1
}

export type SessionMode = 'section' | 'mistakes' | 'starred' | 'pack' | 'mix' | 'test'

export interface SessionRow {
  id: string
  mode: SessionMode
  title: string
  subtitle?: string
  questionIds: string[]
  position: number
  /** questionId -> chosen option key */
  answers: Record<string, string>
  finished: 0 | 1
  /** Mock tests only: when the clock runs out (ms since epoch). Missing = untimed. */
  endsAt?: number
  /** Screen to go back to when the session is closed. */
  returnTo?: string
  createdAt: number
  updatedAt: number
}

export interface FlagRow {
  questionId: string
  reason: 'wrong-answer' | 'bad-explanation' | 'typo' | 'other'
  note?: string
  createdAt: number
}

export interface DailyRow {
  date: string
  answered: number
  correct: number
}

class CtetDB extends Dexie {
  packs!: Table<PackRow, string>
  questions!: Table<QuestionRow, string>
  progress!: Table<ProgressRow, string>
  sessions!: Table<SessionRow, string>
  flags!: Table<FlagRow, string>
  daily!: Table<DailyRow, string>

  constructor() {
    super('ctet-prep')
    // When you change tables later, add this.version(2).stores({...}) below; never edit version 1.
    this.version(1).stores({
      packs: 'packId, paper, source',
      questions: 'id, packId, section, [section+kind], [section+topic]',
      progress: 'questionId, inMistakes, starred, lastAnsweredAt',
      sessions: 'id, updatedAt, finished',
      flags: 'questionId',
      daily: 'date',
    })
  }
}

export const db = new CtetDB()

/** Ask the browser not to evict our data under storage pressure. Safe to call repeatedly. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true
    if (navigator.storage?.persist) return await navigator.storage.persist()
  } catch {
    /* not supported */
  }
  return false
}

export function todayKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Earlier packs had a Hindi section, which the app no longer has. Remove it from devices that still hold it. */
export async function dropOldLanguageQuestions(): Promise<void> {
  await db.transaction('rw', [db.packs, db.questions], async () => {
    const old = await db.questions.where('section').equals('HIN').toArray()
    if (old.length === 0) return
    await db.questions.bulkDelete(old.map((q) => q.id))
    for (const packId of new Set(old.map((q) => q.packId))) {
      const left = await db.questions.where('packId').equals(packId).count()
      if (left) await db.packs.update(packId, { questionCount: left })
      else await db.packs.delete(packId)
    }
  }).catch((e) => console.warn('Could not remove old questions', e))
}
