import { db, todayKey, type ProgressRow, type QuestionRow, type SessionMode, type SessionRow } from '../db/db'
import { sectionInfo, sortSections } from './sections'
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

/** Shuffle, but keep questions about the same reading passage next to each other. */
export function shuffleQuestions(qs: QuestionRow[]): QuestionRow[] {
  const groups = new Map<string, QuestionRow[]>()
  for (const q of qs) {
    const key = q.passageId ? `${q.packId}|${q.passageId}` : q.id
    groups.set(key, [...(groups.get(key) ?? []), q])
  }
  return shuffle([...groups.values()]).flatMap((g) => g.sort((a, b) => a.order - b.order))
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

/* ---------- Mistakes and stars ---------- */

export type ReviseView = 'mistakes' | 'fixed' | 'starred'

export interface ReviseItem {
  q: QuestionRow
  p: ProgressRow
}

export function inView(p: ProgressRow, view: ReviseView): boolean {
  if (view === 'mistakes') return !!p.inMistakes
  if (view === 'fixed') return !p.inMistakes && p.wrongCount > 0
  return !!p.starred
}

/** Every question worth revising (wrong at least once, or starred), most recent first. */
export async function reviseItems(): Promise<ReviseItem[]> {
  const ids = await visiblePackIds()
  const rows = (await db.progress.toArray()).filter((p) => p.wrongCount > 0 || p.inMistakes || p.starred)
  const qs = await db.questions.bulkGet(rows.map((r) => r.questionId))
  return rows
    .map((p, i) => ({ p, q: qs[i] }))
    .filter((x): x is ReviseItem => !!x.q && ids.has(x.q.packId))
    .sort((a, b) => b.p.lastAnsweredAt - a.p.lastAnsweredAt)
}

export async function removeFromMistakes(questionId: string) {
  await db.progress.update(questionId, { inMistakes: 0 })
}

export async function putBackInMistakes(questionId: string) {
  await db.progress.update(questionId, { inMistakes: 1, correctStreak: 0 })
}

export async function toggleStar(questionId: string): Promise<boolean> {
  const p = (await db.progress.get(questionId)) ?? emptyProgress(questionId)
  p.starred = p.starred ? 0 : 1
  await db.progress.put(p)
  return !!p.starred
}

/* ---------- Starting sessions ---------- */

export type Which = 'unseen' | 'all' | 'random' | 'mistakes'
export type KindFilter = 'all' | 'content' | 'pedagogy'

export interface SectionFilter {
  section: string
  kind: KindFilter
  topic: string | null
  packId: string | null
}

export function matchesFilter(q: QuestionRow, f: SectionFilter): boolean {
  return (
    q.section === f.section &&
    (f.kind === 'all' || q.kind === f.kind) &&
    (!f.topic || q.topic === f.topic) &&
    (!f.packId || q.packId === f.packId)
  )
}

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

export async function startSectionSession(f: SectionFilter, which: Which): Promise<string | null> {
  const pool = (await visibleQuestions()).filter((q) => matchesFilter(q, f))
  const progress = await progressMap()
  let list = pool
  if (which === 'unseen') list = pool.filter((q) => !progress.get(q.id)?.attempts)
  if (which === 'mistakes') list = pool.filter((q) => progress.get(q.id)?.inMistakes)
  list = shuffleQuestions(list)
  if (which === 'random') list = list.slice(0, RANDOM_SET_SIZE)
  const pack = f.packId ? await db.packs.get(f.packId) : undefined
  const parts = [
    { unseen: 'New questions', all: 'All questions', random: 'Quick set', mistakes: 'Mistakes' }[which],
    f.kind !== 'all' ? (f.kind === 'content' ? 'Content' : 'Pedagogy') : null,
    f.topic,
    pack?.title,
  ].filter(Boolean)
  return createSession({
    mode: which === 'mistakes' ? 'mistakes' : 'section',
    title: sectionInfo(f.section).name,
    subtitle: parts.join(' · '),
    questionIds: list.map((q) => q.id),
    returnTo: `/section/${f.section}`,
  })
}

export async function startPackSession(
  packId: string,
  which: 'order' | 'unseen' | 'mistakes',
  section?: string,
): Promise<string | null> {
  const pack = await db.packs.get(packId)
  const progress = await progressMap()
  const qs = (await db.questions.where('packId').equals(packId).toArray())
    .filter((q) => !section || q.section === section)
    .filter((q) => {
      if (which === 'unseen') return !progress.get(q.id)?.attempts
      if (which === 'mistakes') return progress.get(q.id)?.inMistakes
      return true
    })
    .sort(byPackOrder)
  const label = { order: 'All questions, in order', unseen: 'New questions', mistakes: 'Mistakes' }[which]
  return createSession({
    mode: which === 'mistakes' ? 'mistakes' : 'pack',
    title: pack?.title ?? 'Pack',
    subtitle: section ? `${sectionInfo(section).name} · ${label}` : label,
    questionIds: qs.map((q) => q.id),
    returnTo: `/pack/${packId}`,
  })
}

/** Practise an explicit list, e.g. one group on the Mistakes screen. */
export async function startReviseSession(view: ReviseView, label: string, items: QuestionRow[]): Promise<string | null> {
  const title = { mistakes: 'Mistakes', fixed: 'Fixed mistakes', starred: 'Starred' }[view]
  return createSession({
    mode: view === 'starred' ? 'starred' : 'mistakes',
    title,
    subtitle: label,
    questionIds: shuffleQuestions(items).map((q) => q.id),
    returnTo: '/mistakes',
  })
}

/**
 * One-tap practice for today: about a third mistakes, the rest new questions,
 * topped up with the questions not seen for the longest time.
 */
export async function startDailySession(size: number): Promise<string | null> {
  const qs = await visibleQuestions()
  const progress = await progressMap()
  const mistakes = shuffle(qs.filter((q) => progress.get(q.id)?.inMistakes))
  const unseen = shuffle(qs.filter((q) => !progress.get(q.id)?.attempts))
  const known = qs
    .filter((q) => progress.get(q.id)?.attempts && !progress.get(q.id)?.inMistakes)
    .sort((a, b) => progress.get(a.id)!.lastAnsweredAt - progress.get(b.id)!.lastAnsweredAt)
  const firstMistakes = mistakes.slice(0, Math.ceil(size / 3))
  const picked = [...firstMistakes, ...unseen, ...mistakes.slice(firstMistakes.length), ...known].slice(0, size)
  return createSession({
    mode: 'mix',
    title: 'Daily practice',
    subtitle: 'Your mistakes and new questions',
    questionIds: shuffleQuestions(picked).map((q) => q.id),
  })
}

/** Pick `size` questions spread evenly over the sections; short sections are made up from the others. */
export function pickTestQuestions(qs: QuestionRow[], sections: string[], size: number): QuestionRow[] {
  const pools = new Map(sections.map((s) => [s, shuffle(qs.filter((q) => q.section === s))]))
  const take = new Map(sections.map((s) => [s, 0]))
  let left = size
  while (left > 0) {
    const open = sections.filter((s) => take.get(s)! < pools.get(s)!.length)
    if (!open.length) break
    for (const s of open) {
      if (left === 0) break
      take.set(s, take.get(s)! + 1)
      left--
    }
  }
  // Section by section, like the real paper.
  return sortSections(sections).flatMap((s) => shuffleQuestions(pools.get(s)!.slice(0, take.get(s)!)))
}

export async function startTest(sections: string[], size: number, timed: boolean): Promise<string | null> {
  const picked = pickTestQuestions(await visibleQuestions(), sections, size)
  return createSession({
    mode: 'test',
    title: 'Mock test',
    subtitle: `${picked.length} question${picked.length === 1 ? '' : 's'}${timed ? ` · ${picked.length} min` : ''}`,
    questionIds: picked.map((q) => q.id),
    returnTo: '/test',
    // CTET gives 150 minutes for 150 questions: one minute each.
    endsAt: timed ? Date.now() + picked.length * 60_000 : undefined,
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

  const key = todayKey()
  const d = (await db.daily.get(key)) ?? { date: key, answered: 0, correct: 0 }
  d.answered++
  if (right) d.correct++
  await db.daily.put(d)
  return p
}

/** Practice: save one answer straight away to the session, the question's progress and today's count. */
export async function recordAnswer(session: SessionRow, q: QuestionRow, chosen: string): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.progress, db.sessions, db.daily, async () => {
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
  await db.transaction('rw', db.progress, db.sessions, db.daily, db.questions, async () => {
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
