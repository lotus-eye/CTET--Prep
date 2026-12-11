import { db, todayKey, type ProgressRow, type QuestionRow, type SessionMode, type SessionRow } from '../db/db'
import { sectionInfo } from './sections'
import { getSettings, type PaperFilter } from './settings'

/** A question leaves the Mistakes list after this many correct answers in a row. */
export const MISTAKE_CLEAR_STREAK = 2
export const RANDOM_SET_SIZE = 20

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Pack ids visible under the current paper filter. */
export async function visiblePackIds(paper: PaperFilter = getSettings().paper): Promise<Set<string>> {
  const packs = await db.packs.toArray()
  return new Set(packs.filter((p) => paper === 'both' || p.paper === 'both' || p.paper === paper).map((p) => p.packId))
}

export async function visibleQuestions(): Promise<QuestionRow[]> {
  const ids = await visiblePackIds()
  const all = await db.questions.toArray()
  return all.filter((q) => ids.has(q.packId))
}

function byPackOrder(a: QuestionRow, b: QuestionRow) {
  return a.packId.localeCompare(b.packId) || a.order - b.order
}

export type Which = 'unseen' | 'all' | 'random'
export type KindFilter = 'all' | 'content' | 'pedagogy'

export interface SectionFilter {
  section: string
  kind: KindFilter
  topic: string | null
}

export async function sectionPool(f: SectionFilter): Promise<QuestionRow[]> {
  const qs = await visibleQuestions()
  return qs.filter(
    (q) => q.section === f.section && (f.kind === 'all' || q.kind === f.kind) && (!f.topic || q.topic === f.topic),
  )
}

export async function createSession(
  mode: SessionMode,
  title: string,
  subtitle: string | undefined,
  questionIds: string[],
): Promise<string | null> {
  if (questionIds.length === 0) return null
  const now = Date.now()
  const id = `${mode}-${now.toString(36)}`
  const row: SessionRow = {
    id,
    mode,
    title,
    subtitle,
    questionIds,
    position: 0,
    answers: {},
    finished: 0,
    createdAt: now,
    updatedAt: now,
  }
  await db.sessions.put(row)
  // Keep the table small: drop finished sessions older than the latest 20.
  const old = await db.sessions.orderBy('updatedAt').reverse().offset(20).primaryKeys()
  if (old.length) await db.sessions.bulkDelete(old as string[])
  return id
}

export async function startSectionSession(f: SectionFilter, which: Which): Promise<string | null> {
  const pool = await sectionPool(f)
  const progress = await db.progress.bulkGet(pool.map((q) => q.id))
  let list = pool
  if (which === 'unseen') list = pool.filter((_, i) => !progress[i] || progress[i]!.attempts === 0)
  list = which === 'random' ? shuffle(list).slice(0, RANDOM_SET_SIZE) : shuffle(list)
  const info = sectionInfo(f.section)
  const parts = [
    which === 'unseen' ? 'Unseen' : which === 'random' ? `Random ${Math.min(RANDOM_SET_SIZE, list.length)}` : 'All',
    f.kind !== 'all' ? (f.kind === 'content' ? 'Content' : 'Pedagogy') : null,
    f.topic,
  ].filter(Boolean)
  return createSession('section', info.name, parts.join(' · '), list.map((q) => q.id))
}

export async function startMistakesSession(section?: string): Promise<string | null> {
  const ids = await visiblePackIds()
  const rows = await db.progress.where('inMistakes').equals(1).toArray()
  const qs = (await db.questions.bulkGet(rows.map((r) => r.questionId))).filter(
    (q): q is QuestionRow => !!q && ids.has(q.packId) && (!section || q.section === section),
  )
  return createSession(
    'mistakes',
    'Mistakes',
    section ? sectionInfo(section).name : 'All sections',
    shuffle(qs).map((q) => q.id),
  )
}

export async function startStarredSession(): Promise<string | null> {
  const ids = await visiblePackIds()
  const rows = await db.progress.where('starred').equals(1).toArray()
  const qs = (await db.questions.bulkGet(rows.map((r) => r.questionId))).filter(
    (q): q is QuestionRow => !!q && ids.has(q.packId),
  )
  return createSession('starred', 'Starred', `${qs.length} questions`, shuffle(qs).map((q) => q.id))
}

export async function startPackSession(packId: string): Promise<string | null> {
  const pack = await db.packs.get(packId)
  const qs = (await db.questions.where('packId').equals(packId).toArray()).sort(byPackOrder)
  return createSession('pack', pack?.title ?? 'Pack', 'In printed order', qs.map((q) => q.id))
}

export async function latestOpenSession(): Promise<SessionRow | undefined> {
  return db.sessions
    .orderBy('updatedAt')
    .reverse()
    .filter((s) => !s.finished)
    .first()
}

function emptyProgress(questionId: string): ProgressRow {
  return {
    questionId,
    attempts: 0,
    correct: 0,
    wrongCount: 0,
    correctStreak: 0,
    lastResult: 'right',
    lastAnsweredAt: 0,
    inMistakes: 0,
    starred: 0,
  }
}

/** Save an answer: updates the session, the question's progress, the mistakes list and today's count. */
export async function recordAnswer(session: SessionRow, q: QuestionRow, chosen: string): Promise<ProgressRow> {
  const right = chosen === q.answer
  const now = Date.now()
  let result!: ProgressRow
  await db.transaction('rw', db.progress, db.sessions, db.daily, async () => {
    const p = (await db.progress.get(q.id)) ?? emptyProgress(q.id)
    p.attempts++
    p.lastAnsweredAt = now
    p.lastResult = right ? 'right' : 'wrong'
    if (right) {
      p.correct++
      p.correctStreak++
      if (p.inMistakes && p.correctStreak >= MISTAKE_CLEAR_STREAK) p.inMistakes = 0
    } else {
      p.wrongCount++
      p.correctStreak = 0
      p.inMistakes = 1
    }
    await db.progress.put(p)
    result = p

    const s = await db.sessions.get(session.id)
    if (s) {
      s.answers = { ...s.answers, [q.id]: chosen }
      s.updatedAt = now
      await db.sessions.put(s)
    }

    const key = todayKey()
    const d = (await db.daily.get(key)) ?? { date: key, answered: 0, correct: 0 }
    d.answered++
    if (right) d.correct++
    await db.daily.put(d)
  })
  return result
}

export async function setPosition(sessionId: string, position: number, finished = false) {
  await db.sessions.update(sessionId, { position, updatedAt: Date.now(), finished: finished ? 1 : 0 })
}

export async function toggleStar(questionId: string): Promise<boolean> {
  const p = (await db.progress.get(questionId)) ?? emptyProgress(questionId)
  p.starred = p.starred ? 0 : 1
  await db.progress.put(p)
  return !!p.starred
}

export async function removeFromMistakes(questionId: string) {
  await db.progress.update(questionId, { inMistakes: 0 })
}

/** Consecutive days (ending today or yesterday) with at least one answer. */
export async function currentStreak(): Promise<number> {
  const days = new Set((await db.daily.toArray()).filter((d) => d.answered > 0).map((d) => d.date))
  const d = new Date()
  if (!days.has(todayKey(d))) d.setDate(d.getDate() - 1)
  let n = 0
  while (days.has(todayKey(d))) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}
