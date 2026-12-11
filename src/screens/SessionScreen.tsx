import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { db, type FlagRow, type QuestionRow } from '../db/db'
import { IconCheck, IconClock, IconClose, IconCross, IconFlag, IconGrid, IconLeft, IconRight, IconStar } from '../components/icons'
import { QuestionReview } from '../components/QuestionReview'
import { ProgressBar, Segmented, Sheet, pct, plural } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo } from '../lib/sections'
import { useSettings } from '../lib/settings'
import {
  MISTAKE_CLEAR_STREAK,
  createSession,
  discardSession,
  recordAnswer,
  saveTestAnswer,
  setPosition,
  submitTest,
  toggleStar,
} from '../lib/study'

export default function SessionScreen({ id }: { id: string }) {
  const session = useLiveQuery(async () => (await db.sessions.get(id)) ?? null, [id])
  const [questions, setQuestions] = useState<QuestionRow[] | null>(null)
  const [pos, setPos] = useState<number | null>(null)
  const [local, setLocal] = useState<Record<string, string>>({})
  const [showSummary, setShowSummary] = useState(false)
  const [sheet, setSheet] = useState<'jump' | 'submit' | null>(null)

  // Load the session's questions once; skip any that were deleted with their pack.
  const loadedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!session || loadedFor.current === session.id) return
    loadedFor.current = session.id
    db.questions.bulkGet(session.questionIds).then((qs) => {
      const found = qs.filter((q): q is QuestionRow => !!q)
      setQuestions(found)
      setPos(Math.min(session.position, Math.max(0, found.length - 1)))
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
        <button
          className="btn"
          onClick={async () => {
            await discardSession(session.id)
            navigate('/')
          }}
        >
          Back to Study
        </button>
      </main>
    )
  }

  const answers = { ...session.answers, ...local }

  const isTest = session.mode === 'test'
  const back = session.returnTo ?? '/'

  const goTo = (next: number) => {
    setPos(next)
    setSheet(null)
    void setPosition(session.id, next)
    window.scrollTo({ top: 0 })
  }

  const submit = async () => {
    await submitTest(session.id)
    setSheet(null)
    setShowSummary(true)
    window.scrollTo({ top: 0 })
  }

  if (showSummary || (isTest && session.finished)) {
    return (
      <Summary
        title={session.title}
        isTest={isTest}
        back={back}
        questions={questions}
        answers={answers}
        onContinue={() => {
          const next = questions.findIndex((q) => !answers[q.id])
          setShowSummary(false)
          setPos(next)
          void setPosition(session.id, next, false)
        }}
      />
    )
  }

  const answeredCount = questions.filter((q) => answers[q.id]).length
  const unanswered = questions.length - answeredCount

  return (
    <>
      <QuestionView
        key={questions[pos].id}
        sessionTitle={session.title}
        isTest={isTest}
        clock={isTest && session.endsAt ? <Clock endsAt={session.endsAt} onEnd={submit} /> : undefined}
        q={questions[pos]}
        prev={pos > 0 ? questions[pos - 1] : undefined}
        index={pos}
        total={questions.length}
        answeredCount={answeredCount}
        chosen={answers[questions[pos].id]}
        onClose={() => navigate(back)}
        onJump={() => setSheet('jump')}
        onAnswer={async (key) => {
          const q = questions[pos]
          setLocal((l) => ({ ...l, [q.id]: key }))
          await (isTest ? saveTestAnswer(session.id, q.id, key) : recordAnswer(session, q, key))
        }}
        onMove={(delta) => {
          const next = pos + delta
          if (next < 0) return
          if (next < questions.length) return goTo(next)
          if (isTest) return setSheet('submit')
          setShowSummary(true)
          void setPosition(session.id, questions.length - 1, true)
          window.scrollTo({ top: 0 })
        }}
      />

      {sheet === 'jump' && (
        <Sheet title="Questions" onClose={() => setSheet(null)}>
          <p className="muted small">
            {answeredCount} answered · {unanswered} left
          </p>
          <div className="jump-grid">
            {questions.map((q, i) => {
              const a = answers[q.id]
              const state = !a ? '' : isTest ? 'done' : a === q.answer ? 'right' : 'wrong'
              const label = !a ? 'not answered' : isTest ? 'answered' : a === q.answer ? 'right' : 'wrong'
              return (
                <button
                  key={q.id}
                  className={`jump ${state}${i === pos ? ' current' : ''}`}
                  aria-label={`Question ${i + 1}, ${label}`}
                  aria-current={i === pos ? 'true' : undefined}
                  onClick={() => goTo(i)}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          {isTest && (
            <button className="btn primary block" onClick={() => setSheet('submit')}>
              Submit test
            </button>
          )}
        </Sheet>
      )}

      {sheet === 'submit' && (
        <Sheet title="Submit the test?" onClose={() => setSheet(null)}>
          <p>
            {unanswered > 0
              ? `${plural(unanswered, 'question')} not answered. There is no negative marking, so a guess costs nothing.`
              : 'You have answered every question.'}
          </p>
          <div className="stack">
            <button className="btn primary block" onClick={submit}>
              Submit test
            </button>
            <button
              className="btn block"
              onClick={() => (unanswered > 0 ? goTo(questions.findIndex((q) => !answers[q.id])) : setSheet(null))}
            >
              {unanswered > 0 ? 'Go to the first unanswered' : 'Keep checking'}
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}

/** Countdown for a timed mock test. Uses the end time, so it stays right if the app was closed. */
function Clock({ endsAt, onEnd }: { endsAt: number; onEnd: () => void }) {
  const [now, setNow] = useState(Date.now())
  const ended = useRef(false)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000))
  useEffect(() => {
    if (left > 0 || ended.current) return
    ended.current = true
    onEnd()
  }, [left, onEnd])
  return (
    <span className={'clock' + (left <= 60 ? ' low' : '')} role="timer">
      <IconClock size={16} /> {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  )
}
function QuestionView(props: {
  sessionTitle: string
  /** Mock test: choices can change and nothing is revealed until the end. */
  isTest: boolean
  clock?: ReactNode
  q: QuestionRow
  prev?: QuestionRow
  index: number
  total: number
  answeredCount: number
  chosen?: string
  onAnswer: (key: string) => void
  onClose: () => void
  onJump: () => void
  onMove: (delta: number) => void
}) {
  const { q, chosen, index, total, isTest } = props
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
  const revealed = answered && !isTest
  const right = chosen === q.answer
  const isLast = index === total - 1
  const passageOpenByDefault = !!q.passage && props.prev?.passageId !== q.passageId

  const answer = (k: string) => {
    if (revealed) return
    if (!isTest && k !== q.answer && settings.vibrate) navigator.vibrate?.(40)
    props.onAnswer(k)
  }

  useEffect(() => {
    if (revealed) {
      const t = setTimeout(() => explRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60)
      return () => clearTimeout(t)
    }
  }, [revealed])

  // Keyboard: A-E or 1-5 to answer, arrows to move (handy on a laptop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('textarea,input,dialog')) return
      const k = e.key.toUpperCase()
      const byNumber = keys[Number(k) - 1]
      if (keys.includes(k)) answer(k)
      else if (byNumber) answer(byNumber)
      else if (e.key === 'ArrowRight' && !isLast) props.onMove(1)
      else if (e.key === 'ArrowLeft') props.onMove(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const meta = [sectionInfo(q.section).short, q.topic, q.kind === 'pedagogy' ? 'Pedagogy' : null].filter(Boolean)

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
        if (Math.abs(dx) > 80 && Math.abs(dy) < 50 && !(dx < 0 && isLast)) props.onMove(dx < 0 ? 1 : -1)
      }}
    >
      <header className="session-head">
        <button className="icon-btn" aria-label="Close and save" onClick={props.onClose}>
          <IconClose />
        </button>
        <button className="session-title" onClick={props.onJump} aria-label={`Question ${index + 1} of ${total}. Show all questions`}>
          <span>{props.clock ?? props.sessionTitle}</span>
          <b>
            {index + 1} / {total} <IconGrid size={16} />
          </b>
        </button>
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
          const state = !answered ? '' : isTest ? (k === chosen ? 'picked' : '') : k === q.answer ? 'correct' : k === chosen ? 'wrong' : 'dim'
          return (
            <button
              key={k}
              role="listitem"
              className={`option ${state}`}
              onClick={() => answer(k)}
              aria-disabled={revealed}
              aria-pressed={isTest ? k === chosen : undefined}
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

      {revealed && (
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

          {progress && !right && <p className="muted small">Added to Mistakes. Get it right twice in a row to clear it.</p>}
          {progress && right && progress.wrongCount > 0 && progress.inMistakes === 0 && progress.correctStreak === MISTAKE_CLEAR_STREAK && (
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
          {isTest && isLast ? 'Submit test' : answered ? (isLast ? 'Finish' : 'Next') : isLast ? 'Skip and finish' : 'Skip'}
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
      <p className="muted small">Saved on this phone. Send your reports from Settings so they can be fixed.</p>
    </div>
  )
}

function Summary({
  title,
  isTest,
  back,
  questions,
  answers,
  onContinue,
}: {
  title: string
  isTest: boolean
  back: string
  questions: QuestionRow[]
  answers: Record<string, string>
  onContinue: () => void
}) {
  const answered = questions.filter((q) => answers[q.id])
  const right = answered.filter((q) => answers[q.id] === q.answer)
  const wrong = answered.filter((q) => answers[q.id] !== q.answer)
  const skipped = questions.filter((q) => !answers[q.id])
  const [show, setShow] = useState<'wrong' | 'all'>(wrong.length ? 'wrong' : 'all')

  // In a test an unanswered question scores nothing; in practice it simply does not count.
  const outOf = isTest ? questions.length : answered.length
  const score = pct(right.length, outOf)
  const bySection = new Map<string, { n: number; r: number }>()
  for (const q of isTest ? questions : answered) {
    const s = bySection.get(q.section) ?? { n: 0, r: 0 }
    s.n++
    if (answers[q.id] === q.answer) s.r++
    bySection.set(q.section, s)
  }
  const listed = show === 'wrong' ? wrong : questions

  return (
    <main className="screen session done">
      <header className="session-head">
        <button className="icon-btn" aria-label="Close" onClick={() => navigate(back)}>
          <IconClose />
        </button>
        <div className="session-title">
          <span>{title}</span>
          <b>Done</b>
        </div>
        <span className="head-space" />
      </header>

      <section className="card summary">
        <div className="score">
          <b>
            {right.length}/{outOf}
          </b>
          <span>{outOf ? `${score}% right` : 'No answers'}</span>
        </div>
        {isTest && <p>{score >= 60 ? 'Above 60%, the usual qualifying mark.' : '60% is the usual qualifying mark.'}</p>}
        {skipped.length > 0 && <p className="muted">{skipped.length} not answered</p>}
        {bySection.size > 1 && (
          <ul className="sec-scores">
            {[...bySection].map(([code, s]) => (
              <li key={code}>
                <span>{sectionInfo(code).name}</span>
                <b>
                  {s.r}/{s.n}
                </b>
              </li>
            ))}
          </ul>
        )}
        {wrong.length > 0 && (
          <p className="muted small">
            {wrong.length === 1 ? 'The wrong one is' : `The ${wrong.length} wrong ones are`} saved in Mistakes.
          </p>
        )}
      </section>

      <div className="stack">
        {wrong.length > 0 && (
          <button
            className="btn primary block"
            onClick={async () => {
              const id = await createSession({
                mode: 'mistakes',
                title: 'Retry wrong answers',
                subtitle: title,
                questionIds: wrong.map((q) => q.id),
                returnTo: back,
              })
              if (id) navigate(`/session/${id}`, true)
            }}
          >
            Retry {wrong.length === 1 ? 'the wrong one' : `the ${wrong.length} wrong ones`}
          </button>
        )}
        {!isTest && skipped.length > 0 && (
          <button className="btn block" onClick={onContinue}>
            Answer the {plural(skipped.length, 'skipped question')}
          </button>
        )}
        <button className="btn block" onClick={() => navigate('/')}>
          Back to Study
        </button>
      </div>

      <h2 className="section-title">Review</h2>
      {wrong.length > 0 && (
        <Segmented
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: 'wrong', label: `Wrong (${wrong.length})` },
            { value: 'all', label: `All (${questions.length})` },
          ]}
        />
      )}
      <ul className="review-list">
        {listed.map((q) => (
          <QuestionReview
            key={q.id}
            q={q}
            chosen={answers[q.id]}
            meta={[sectionInfo(q.section).short, q.topic].filter(Boolean).join(' · ')}
            mark={!answers[q.id] ? 'skipped' : answers[q.id] === q.answer ? 'right' : 'wrong'}
          />
        ))}
      </ul>
    </main>
  )
}
