import { db, type ProgressRow, type QuestionRow, type SessionMode, type SessionRow } from '../db/db'
import { sectionInfo } from './sections'

/** A question leaves the Mistakes list after this many correct answers in a row. */
export const MISTAKE_CLEAR_STREAK = 2

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Shuffle, but keep questions about the same reading passage next to each other. */
function shuffleQuestions(qs: QuestionRow[]): QuestionRow[] {
  const groups = new Map<string, QuestionRow[]>()
  for (const q of qs) {
    const key = q.passageId ? `${q.packId}|${q.passageId}` : q.id
    groups.set(key, [...(groups.get(key) ?? []), q])
  }
  return shuffle([...groups.values()]).flatMap((g) => g.sort((a, b) => a.order - b.order))
}

/* ---------- Totals ---------- */

export interface Tally {
  total: number
  seen: number
  attempts: number
  correct: number
  mistakes: number
}

const emptyTally = (): Tally => ({ total: 0, seen: 0, attempts: 0, correct: 0, mistakes: 0 })

/** Add up progress for a list of questions, split by any key (section, pack, topic...). */
export function tallyBy(
  qs: QuestionRow[],
  progress: Map<string, ProgressRow>,
  key: (q: QuestionRow) => string | undefined,
): Map<string, Tally> {
  const out = new Map<string, Tally>()
  for (const q of qs) {
    const k = key(q)
    if (k === undefined) continue
    const t = out.get(k) ?? emptyTally()
    const p = progress.get(q.id)
    t.total++
    if (p?.attempts) {
      t.seen++
      t.attempts += p.attempts
      t.correct += p.correct
    }
    if (p?.inMistakes) t.mistakes++
    out.set(k, t)
  }
  return out
}

export function tally(qs: QuestionRow[], progress: Map<string, ProgressRow>): Tally {
  return tallyBy(qs, progress, () => '').get('') ?? emptyTally()
}

export async function progressMap(): Promise<Map<string, ProgressRow>> {
  return new Map((await db.progress.toArray()).map((p) => [p.questionId, p]))
}

/* ---------- Mistakes ---------- */

export interface MistakeItem {
  q: QuestionRow
  p: ProgressRow
}

/** Questions waiting in Mistakes, most recent first. */
export async function mistakeItems(): Promise<MistakeItem[]> {
  const rows = await db.progress.where('inMistakes').equals(1).toArray()
  const qs = await db.questions.bulkGet(rows.map((r) => r.questionId))
  return rows
    .map((p, i) => ({ p, q: qs[i] }))
    .filter((x): x is MistakeItem => !!x.q)
    .sort((a, b) => b.p.lastAnsweredAt - a.p.lastAnsweredAt)
}

export async function removeFromMistakes(questionId: string) {
  await db.progress.update(questionId, { inMistakes: 0 })
}

/* ---------- Starting sessions ---------- */

interface NewSession {
  mode: SessionMode
  title: string
  subtitle?: string
  questionIds: string[]
  returnTo?: string
  endsAt?: number
}

export async function createSession(s: NewSession): Promise<string | null> {
  if (s.questionIds.length === 0) return null
  const now = Date.now()
  const id = `${s.mode}-${now.toString(36)}`
  const row: SessionRow = { ...s, id, position: 0, answers: {}, finished: 0, createdAt: now, updatedAt: now }
  await db.sessions.put(row)
  // Keep the table small: only the latest 30 sessions stay.
  const old = await db.sessions.orderBy('updatedAt').reverse().offset(30).primaryKeys()
  if (old.length) await db.sessions.bulkDelete(old as string[])
  return id
}

async function paperQuestions(packId: string, section?: string): Promise<QuestionRow[]> {
  const qs = await db.questions.where('packId').equals(packId).toArray()
  return qs.filter((q) => !section || q.section === section).sort((a, b) => a.order - b.order)
}

/** Practise a paper or one of its sections: the questions not tried yet, or all of them once every one is done. */
export async function startPackSession(packId: string, section?: string): Promise<string | null> {
  const pack = await db.packs.get(packId)
  const progress = await progressMap()
  const all = await paperQuestions(packId, section)
  const unseen = all.filter((q) => !progress.get(q.id)?.attempts)
  return createSession({
    mode: 'pack',
    title: pack?.title ?? 'Paper',
    subtitle: section ? sectionInfo(section).name : undefined,
    questionIds: (unseen.length ? unseen : all).map((q) => q.id),
    returnTo: `/pack/${packId}`,
  })
}

/** The whole paper against the clock. CTET gives one minute per question. */
export async function startPackTest(packId: string): Promise<string | null> {
  const pack = await db.packs.get(packId)
  const qs = await paperQuestions(packId)
  return createSession({
    mode: 'test',
    title: pack?.title ?? 'Paper',
    subtitle: 'Timed test',
    questionIds: qs.map((q) => q.id),
    returnTo: `/pack/${packId}`,
    endsAt: Date.now() + qs.length * 60_000,
  })
}

/** Practise an explicit list, e.g. one group on the Mistakes screen. */
export async function startMistakesSession(label: string, items: QuestionRow[]): Promise<string | null> {
  return createSession({
    mode: 'mistakes',
    title: 'Mistakes',
    subtitle: label,
    questionIds: shuffleQuestions(items).map((q) => q.id),
    returnTo: '/mistakes',
  })
}

/** The most recent unfinished session that still has questions installed. */
export async function latestOpenSession(): Promise<SessionRow | undefined> {
  const open = await db.sessions
    .orderBy('updatedAt')
    .reverse()
    .filter((s) => !s.finished)
    .toArray()
  for (const s of open) {
    const n = await db.questions.where('id').anyOf(s.questionIds).count()
    if (n > 0) return s
  }
  return undefined
}

export async function discardSession(id: string) {
  await db.sessions.delete(id)
}

/* ---------- Saving answers ---------- */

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

async function scoreAnswer(q: QuestionRow, chosen: string, now: number): Promise<ProgressRow> {
  const right = chosen === q.answer
  const p = (await db.progress.get(q.id)) ?? emptyProgress(q.id)
  p.attempts++
  p.lastAnsweredAt = now
  p.lastResult = right ? 'right' : 'wrong'
  p.lastChosen = chosen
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
  return p
}

/** Practice: save one answer straight away to the session, and the question's progress. */
export async function recordAnswer(session: SessionRow, q: QuestionRow, chosen: string): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.progress, db.sessions, async () => {
    const s = await db.sessions.get(session.id)
    // Ignore a second tap on a question already answered in this session.
    if (s?.answers[q.id]) return
    await scoreAnswer(q, chosen, now)
    if (s) await db.sessions.put({ ...s, answers: { ...s.answers, [q.id]: chosen }, updatedAt: now })
  })
}

/** Mock test: keep the choice (it can still change); nothing is marked until the test is submitted. */
export async function saveTestAnswer(sessionId: string, questionId: string, chosen: string): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(sessionId)
    if (!s || s.finished) return
    await db.sessions.put({ ...s, answers: { ...s.answers, [questionId]: chosen }, updatedAt: Date.now() })
  })
}

/** Mock test: mark every answer. Safe to call twice (the button and the clock can race). */
export async function submitTest(sessionId: string): Promise<void> {
  await db.transaction('rw', db.progress, db.sessions, db.questions, async () => {
    const s = await db.sessions.get(sessionId)
    if (!s || s.finished) return
    const now = Date.now()
    const qs = await db.questions.bulkGet(s.questionIds)
    for (const q of qs) {
      if (q && s.answers[q.id]) await scoreAnswer(q, s.answers[q.id], now)
    }
    await db.sessions.put({ ...s, finished: 1, updatedAt: now })
  })
}

export async function setPosition(sessionId: string, position: number, finished?: boolean) {
  await db.sessions.update(sessionId, {
    position,
    updatedAt: Date.now(),
    ...(finished === undefined ? {} : { finished: finished ? 1 : 0 }),
  })
}
