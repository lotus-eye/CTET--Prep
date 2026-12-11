import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { IconTrash } from '../components/icons'
import { ProgressBar, TopBar, pct, plural } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { progressMap, startPackSession, tally, tallyBy } from '../lib/study'
import { openMistakes } from './MistakesScreen'

export default function PackDetail({ packId }: { packId: string }) {
  const [confirm, setConfirm] = useState(false)
  const data = useLiveQuery(async () => {
    const pack = await db.packs.get(packId)
    if (!pack) return null
    const qs = await db.questions.where('packId').equals(packId).toArray()
    const progress = await progressMap()
    const bySection = tallyBy(qs, progress, (q) => q.section)
    return {
      pack,
      all: tally(qs, progress),
      sections: sortSections([...bySection.keys()]).map((code) => ({ code, ...bySection.get(code)! })),
    }
  }, [packId])

  if (data === undefined) return <main className="screen" />
  if (data === null) {
    return (
      <main className="screen">
        <TopBar title="Pack" back="/packs" />
        <p className="card">This pack is not installed.</p>
      </main>
    )
  }

  const { pack, all } = data
  const unseen = all.total - all.seen
  const start = async (which: 'order' | 'unseen' | 'mistakes', section?: string) => {
    const id = await startPackSession(packId, which, section)
    if (id) navigate(`/session/${id}`)
  }

  return (
    <main className="screen">
      <TopBar title={pack.title} back="/packs" />

      <section className="card">
        <p className="muted small">
          {plural(pack.questionCount, 'question')} · {pack.paper === 'both' ? 'Paper I & II' : `Paper ${pack.paper}`} ·{' '}
          {pack.source === 'pyq' ? 'Past paper' : 'Practice'} · version {pack.version}
        </p>
        {pack.description && <p>{pack.description}</p>}
        <ProgressBar value={all.total ? all.seen / all.total : 0} label="Pack done" />
        <div className="row between small">
          <span>
            {all.seen} of {all.total} done
          </span>
          <b>{all.attempts ? `${pct(all.correct, all.attempts)}% right` : 'Not started'}</b>
        </div>
      </section>

      <div className="stack">
        <button className="btn primary big" disabled={!unseen} onClick={() => start('unseen')}>
          <span>New questions</span>
          <small>{unseen ? `${unseen} you have not tried` : 'You have tried them all'}</small>
        </button>
        <button className="btn big" onClick={() => start('order')}>
          <span>All questions</span>
          <small>{all.total}, in the pack's order</small>
        </button>
        {all.mistakes > 0 && (
          <button className="btn big bad" onClick={() => start('mistakes')}>
            <span>Fix mistakes</span>
            <small>{plural(all.mistakes, 'question')} you got wrong</small>
          </button>
        )}
      </div>

      <h2 className="section-title">Sections in this pack</h2>
      <div className="list">
        {data.sections.map((s) => (
          <button key={s.code} className="list-row" onClick={() => start('order', s.code)}>
            <span className="row-text">
              {sectionInfo(s.code).name}
              <small className="muted">
                {s.seen} of {s.total} done{s.attempts ? ` · ${pct(s.correct, s.attempts)}% right` : ''}
              </small>
            </span>
            {s.mistakes > 0 && <span className="count">{plural(s.mistakes, 'mistake')}</span>}
          </button>
        ))}
      </div>

      {all.mistakes > 0 && (
        <button className="link-btn" onClick={() => openMistakes('pack', packId)}>
          See the mistakes in this pack ({all.mistakes})
        </button>
      )}

      {confirm ? (
        <div className="confirm row">
          <span className="small">Remove this pack? Your answers are kept in case you add it again.</span>
          <button
            className="btn small-btn danger"
            onClick={async () => {
              await db.transaction('rw', db.packs, db.questions, async () => {
                await db.questions.where('packId').equals(packId).delete()
                await db.packs.delete(packId)
              })
              navigate('/packs', true)
            }}
          >
            Remove
          </button>
          <button className="btn small-btn" onClick={() => setConfirm(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button className="link-btn danger" onClick={() => setConfirm(true)}>
          <IconTrash size={18} /> Remove pack
        </button>
      )}
    </main>
  )
}
