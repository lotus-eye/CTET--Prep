import { useState, type ReactNode } from 'react'
import type { QuestionRow } from '../db/db'
import { useSettings } from '../lib/settings'
import { IconCheck, IconCross } from './icons'

/** One question in a list: tap to open its options, the correct answer and the explanation. */
export function QuestionReview({
  q,
  chosen,
  meta,
  mark,
  actions,
}: {
  q: QuestionRow
  chosen?: string
  meta?: string
  mark?: 'right' | 'wrong' | 'skipped'
  actions?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const settings = useSettings()
  const hi = settings.hindi ? q.hi : undefined
  const lang = hi?.question ? 'hi' : 'en'

  return (
    <li className={'review' + (open ? ' open' : '')}>
      <button className="review-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {mark && (
          <span className={`review-mark ${mark}`}>
            {mark === 'right' ? <IconCheck size={14} /> : mark === 'wrong' ? <IconCross size={14} /> : '–'}
            <span className="sr-only">{mark}</span>
          </span>
        )}
        <span className="review-text">
          {meta && <span className="m-meta">{meta}</span>}
          <span className="m-text" lang={lang}>
            {hi?.question || q.question}
          </span>
        </span>
        <span className="chev" aria-hidden="true" />
      </button>
      {open && (
        <div className="review-body">
          {q.passage && (
            <details className="passage">
              <summary>{q.passage.title || 'Read the passage'}</summary>
              <div className="passage-text">{q.passage.text}</div>
            </details>
          )}
          {q.image && <img className="q-image" src={q.image} alt="Figure for this question" />}
          <ul className="review-options" lang={lang}>
            {Object.keys(q.options)
              .sort()
              .map((k) => (
                <li key={k} className={k === q.answer ? 'correct' : k === chosen ? 'wrong' : ''}>
                  <b>{k}</b>
                  <span>
                    {hi?.options?.[k] || q.options[k]}
                    {k === q.answer && <em> {k === chosen ? 'Your answer, correct' : 'Correct answer'}</em>}
                    {k === chosen && k !== q.answer && <em> Your answer</em>}
                  </span>
                </li>
              ))}
          </ul>
          <p className="expl-text" lang={lang}>
            {hi?.explanation || q.explanation}
          </p>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
    </li>
  )
}
