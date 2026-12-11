import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { db, type FlagRow, type QuestionRow } from '../db/db'
import { IconCheck, IconClose, IconCross, IconFlag, IconLeft, IconRight, IconStar } from '../components/icons'
import { ProgressBar, pct } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo } from '../lib/sections'
import { useSettings } from '../lib/settings'
import { createSession, recordAnswer, setPosition, toggleStar } from '../lib/study'

export default function SessionScreen({ id }: { id: string }) {
  const session = useLiveQuery(async () => (await db.sessions.get(id)) ?? null, [id])
  const [questions, setQuestions] = useState<QuestionRow[] | null>(null)
  const [pos, setPos] = useState<number | null>(null)
  const [local, setLocal] = useState<Record<string, string>>({})
  const [showSummary, setShowSummary] = useState(false)

  // Load the session's questions once; skip any that were deleted with their pack.
  const loadedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!session || loadedFor.current === session.id) return
    loadedFor.current = session.id
    db.questions.bulkGet(session.questionIds).then((qs) => {
      setQuestions(qs.filter((q): q is QuestionRow => !!q))
      setPos(Math.min(session.position, Math.max(0, qs.length - 1)))
      setShowSummary(!!session.finished)
    })
  }, [session])

  if (session === null) {
    return (
      <main className="screen session">
        <p className="card">This session no longer exists.</p>
        <button className="btn" onClick={() => navigate('/')}>
          Back to Study
        </button>
      </main>
    )
  }
  if (session === undefined || questions === null || pos === null) {
    return <main className="screen session" />
  }
  if (questions.length === 0) {
    return (
      <main className="screen session">
        <p className="card">The questions in this session were removed with their pack.</p>
        <button className="btn" onClick={() => navigate('/')}>
          Back to Study
        </button>
      </main>
    )
  }

  const answers = { ...session.answers, ...local }

  if (showSummary) {
    return <Summary title={session.title} questions={questions} answers={answers} />
  }

  return (
    <QuestionView
      key={questions[pos].id}
      sessionTitle={session.title}
      q={questions[pos]}
      prev={pos > 0 ? questions[pos - 1] : undefined}
      index={pos}
      total={questions.length}
      answeredCount={questions.filter((q) => answers[q.id]).length}
      chosen={answers[questions[pos].id]}
      onAnswer={async (key) => {
        setLocal((l) => ({ ...l, [questions[pos].id]: key }))
        await recordAnswer(session, questions[pos], key)
      }}
      onMove={(delta) => {
        const next = pos + delta
        if (next < 0) return
        if (next >= questions.length) {
          setShowSummary(true)
          void setPosition(session.id, questions.length - 1, true)
          return
        }
        setPos(next)
        void setPosition(session.id, next)
        window.scrollTo({ top: 0 })
      }}
    />
  )
}

function QuestionView(props: {
  sessionTitle: string
  q: QuestionRow
  prev?: QuestionRow
  index: number
  total: number
  answeredCount: number
  chosen?: string
  onAnswer: (key: string) => void
  onMove: (delta: number) => void
}) {
  const { q, chosen, index, total } = props
  const settings = useSettings()
  const hasHindi = !!q.hi?.question
  const [lang, setLang] = useState<'en' | 'hi'>(hasHindi && settings.hindi ? 'hi' : 'en')
  const progress = useLiveQuery(() => db.progress.get(q.id), [q.id])
  const flag = useLiveQuery(() => db.flags.get(q.id), [q.id])
  const [flagOpen, setFlagOpen] = useState(false)
  const explRef = useRef<HTMLDivElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)

  const hi = lang === 'hi' ? q.hi : undefined
  const questionText = hi?.question || q.question
  const optionText = (k: string) => hi?.options?.[k] || q.options[k]
  const explanation = hi?.explanation || q.explanation
  const keys = Object.keys(q.options).sort()
  const answered = !!chosen
  const right = chosen === q.answer
  const isLast = index === total - 1
  const passageOpenByDefault = !!q.passage && props.prev?.passageId !== q.passageId

  const answer = (k: string) => {
    if (answered) return
    if (k !== q.answer && settings.vibrate) navigator.vibrate?.(40)
    props.onAnswer(k)
  }

  useEffect(() => {
    if (answered) {
      const t = setTimeout(() => explRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60)
      return () => clearTimeout(t)
    }
  }, [answered])

  // Keyboard: A-E or 1-5 to answer, arrows to move (handy on a laptop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('textarea,input')) return
      const k = e.key.toUpperCase()
      const byNumber = keys[Number(k) - 1]
      if (keys.includes(k)) answer(k)
      else if (byNumber) answer(byNumber)
      else if (e.key === 'ArrowRight') props.onMove(1)
      else if (e.key === 'ArrowLeft') props.onMove(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const meta = [sectionInfo(q.section).short, q.topic, q.kind === 'pedagogy' ? 'Pedagogy' : null].filter(Boolean)
  const wrongNote = chosen && !right ? q.optionNotes?.[chosen] : undefined
  const otherNotes = Object.entries(q.optionNotes ?? {}).filter(([k]) => k !== chosen && k !== q.answer)

  return (
    <main
      className="screen session"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const t = touch.current
        touch.current = null
        if (!t) return
        const dx = e.changedTouches[0].clientX - t.x
        const dy = e.changedTouches[0].clientY - t.y
        if (Math.abs(dx) > 80 && Math.abs(dy) < 50) props.onMove(dx < 0 ? 1 : -1)
      }}
    >
      <header className="session-head">
        <button className="icon-btn" aria-label="Close and save" onClick={() => navigate('/')}>
          <IconClose />
        </button>
        <div className="session-title">
          <span>{props.sessionTitle}</span>
          <b>
            {index + 1} / {total}
          </b>
        </div>
        <button
          className={'icon-btn star' + (progress?.starred ? ' on' : '')}
          aria-label={progress?.starred ? 'Remove star' : 'Star this question'}
          aria-pressed={!!progress?.starred}
          onClick={() => toggleStar(q.id)}
        >
          <IconStar filled={!!progress?.starred} />
        </button>
      </header>
      <ProgressBar value={props.answeredCount / total} label="Session progress" />

      <div className="q-meta">
        <span>{meta.join(' · ')}</span>
        {hasHindi && (
          <button className="lang-btn" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>
            {lang === 'en' ? 'हिंदी' : 'English'}
          </button>
        )}
      </div>

      {q.passage && (
        <details className="passage" open={passageOpenByDefault}>
          <summary>{(lang === 'hi' && q.passage.hi?.title) || q.passage.title || 'Read the passage'}</summary>
          <div className="passage-text">{(lang === 'hi' && q.passage.hi?.text) || q.passage.text}</div>
        </details>
      )}

      <h2 className="q-text" lang={lang}>
        {questionText}
      </h2>
      {q.image && <img className="q-image" src={q.image} alt="Figure for this question" />}

      <div className="options" role="list">
        {keys.map((k) => {
          const state = !answered ? '' : k === q.answer ? 'correct' : k === chosen ? 'wrong' : 'dim'
          return (
            <button
              key={k}
              role="listitem"
              className={`option ${state}`}
              onClick={() => answer(k)}
              aria-disabled={answered}
              lang={lang}
            >
              <span className="opt-key" aria-hidden="true">
                {state === 'correct' ? <IconCheck size={18} /> : state === 'wrong' ? <IconCross size={18} /> : k}
              </span>
              <span className="opt-text">{optionText(k)}</span>
              {state === 'correct' && <span className="sr-only"> (correct answer)</span>}
              {state === 'wrong' && <span className="sr-only"> (your answer, wrong)</span>}
            </button>
          )
        })}
      </div>

      {answered && (
        <div className={'explain ' + (right ? 'good' : 'bad')} ref={explRef} aria-live="polite">
          <p className="verdict">
            {right ? (
              <>
                <IconCheck size={20} /> Correct!
              </>
            ) : (
              <>
                <IconCross size={20} /> Not quite. You chose {chosen}; the answer is {q.answer}.
              </>
            )}
          </p>
          <p className="answer-line" lang={lang}>
            <b>Answer {q.answer}:</b> {optionText(q.answer)}
          </p>
          <p className="expl-text" lang={lang}>
            {explanation}
          </p>
          {wrongNote && (
            <p className="note">
              <b>Why not {chosen}:</b> {wrongNote}
            </p>
          )}
          {otherNotes.length > 0 && (
            <details className="others">
              <summary>Why not the other options</summary>
              {otherNotes.map(([k, note]) => (
                <p key={k}>
                  <b>{k}:</b> {note}
                </p>
              ))}
            </details>
          )}
          {progress && !right && <p className="muted small">Added to Mistakes. Get it right twice in a row to clear it.</p>}
          {progress && right && progress.wrongCount > 0 && progress.inMistakes === 0 && progress.correctStreak === 2 && (
            <p className="muted small">Cleared from Mistakes. Well done!</p>
          )}
          <div className="explain-actions">
            <button className="link-btn" onClick={() => setFlagOpen((o) => !o)}>
              <IconFlag size={18} /> {flag ? 'Flagged' : 'Report a problem'}
            </button>
          </div>
          {flagOpen && <FlagForm questionId={q.id} existing={flag} onDone={() => setFlagOpen(false)} />}
        </div>
      )}

      <div className="action-bar">
        <button className="btn" disabled={index === 0} onClick={() => props.onMove(-1)} aria-label="Previous question">
          <IconLeft size={22} />
        </button>
        <button className={'btn grow' + (answered ? ' primary' : '')} onClick={() => props.onMove(1)}>
          {answered ? (isLast ? 'Finish' : 'Next') : isLast ? 'Skip and finish' : 'Skip'}
          {!isLast && <IconRight size={22} />}
        </button>
      </div>
    </main>
  )
}

function FlagForm({ questionId, existing, onDone }: { questionId: string; existing?: FlagRow; onDone: () => void }) {
  const [reason, setReason] = useState<FlagRow['reason']>(existing?.reason ?? 'wrong-answer')
  const [note, setNote] = useState(existing?.note ?? '')
  const reasons: { v: FlagRow['reason']; label: string }[] = [
    { v: 'wrong-answer', label: 'Wrong answer' },
    { v: 'bad-explanation', label: 'Bad explanation' },
    { v: 'typo', label: 'Typo' },
    { v: 'other', label: 'Other' },
  ]
  return (
    <div className="flag-form">
      <div className="chips">
        {reasons.map((r) => (
          <button key={r.v} className={'chip' + (reason === r.v ? ' on' : '')} onClick={() => setReason(r.v)}>
            {r.label}
          </button>
        ))}
      </div>
      <textarea
        placeholder="Optional note (what is wrong?)"
        value={note}
        rows={2}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="row">
        <button
          className="btn primary"
          onClick={async () => {
            await db.flags.put({ questionId, reason, note: note.trim() || undefined, createdAt: Date.now() })
            onDone()
          }}
        >
          Save report
        </button>
        {existing && (
          <button
            className="btn"
            onClick={async () => {
              await db.flags.delete(questionId)
              onDone()
            }}
          >
            Remove
          </button>
        )}
      </div>
      <p className="muted small">Reports are included in your backup file so they can be fixed in the next pack.</p>
    </div>
  )
}

function Summary({
  title,
  questions,
  answers,
}: {
  title: string
  questions: QuestionRow[]
  answers: Record<string, string>
}) {
  const answered = questions.filter((q) => answers[q.id])
  const right = answered.filter((q) => answers[q.id] === q.answer)
  const wrong = answered.filter((q) => answers[q.id] !== q.answer)
  const m = new Map<string, { n: number; r: number }>()
  for (const q of answered) {
    const s = m.get(q.section) ?? { n: 0, r: 0 }
    s.n++
    if (answers[q.id] === q.answer) s.r++
    m.set(q.section, s)
  }
  const bySection = [...m.entries()]

  return (
    <main className="screen session">
      <header className="session-head">
        <button className="icon-btn" aria-label="Close" onClick={() => navigate('/')}>
          <IconClose />
        </button>
        <div className="session-title">
          <span>{title}</span>
          <b>Done</b>
        </div>
        <span />
      </header>
      <section className="card summary">
        <p className="eyebrow">Session complete</p>
        <div className="score">
          <b>
            {right.length}/{answered.length}
          </b>
          <span>{answered.length ? `${pct(right.length, answered.length)}% right` : 'No answers'}</span>
        </div>
        {answered.length < questions.length && (
          <p className="muted">{questions.length - answered.length} skipped</p>
        )}
        {bySection.length > 1 && (
          <ul className="sec-scores">
            {bySection.map(([code, s]) => (
              <li key={code}>
                <span>{sectionInfo(code).name}</span>
                <b>
                  {s.r}/{s.n}
                </b>
              </li>
            ))}
          </ul>
        )}
        {wrong.length > 0 && <p>{wrong.length} added to your Mistakes list.</p>}
      </section>
      <div className="stack">
        {wrong.length > 0 && (
          <button
            className="btn primary block"
            onClick={async () => {
              const id = await createSession(
                'mistakes',
                'Retry wrong answers',
                title,
                wrong.map((q) => q.id),
              )
              if (id) navigate(`/session/${id}`)
            }}
          >
            Retry the {wrong.length} wrong {wrong.length === 1 ? 'one' : 'ones'} now
          </button>
        )}
        <button className="btn block" onClick={() => navigate('/')}>
          Back to Study
        </button>
      </div>
    </main>
  )
}
