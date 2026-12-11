import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { TopBar, pct } from '../components/ui'
import { removePaper } from '../lib/catalog'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { progressMap, startPackSession, startPackTest, tally, tallyBy } from '../lib/study'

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
        <TopBar title="Paper" back="/" />
        <p className="card">This paper is no longer here.</p>
      </main>
    )
  }

  const { pack, all } = data
  const left = all.total - all.seen
  const open = (id: string | null) => {
    if (id) navigate(`/session/${id}`)
  }
  const practise = async (section?: string) => open(await startPackSession(packId, section))

  return (
    <main className="screen">
      <TopBar
        title={pack.title}
        sub={`${all.seen} of ${all.total} done${all.attempts ? ` · ${pct(all.correct, all.attempts)}% right` : ''}`}
        back="/"
      />

      <div className="stack">
        <button className="btn primary big" onClick={() => practise()}>
          <span>{left ? 'Practise' : 'Practise again'}</span>
          <small>{left && all.seen ? `${left} questions left` : `${all.total} questions`}, answers shown as you go</small>
        </button>
        <button className="btn big" onClick={async () => open(await startPackTest(packId))}>
          <span>Timed test</span>
          <small>
            {all.total} questions in {all.total} minutes, answers at the end
          </small>
        </button>
      </div>

      <h2 className="section-title">Practise one section</h2>
      <div className="list">
        {data.sections.map((s) => (
          <button key={s.code} className="list-row" onClick={() => practise(s.code)}>
            <span className="row-text">
              {sectionInfo(s.code).name}
              <small className="muted">
                {s.seen} of {s.total} done{s.attempts ? ` · ${pct(s.correct, s.attempts)}% right` : ''}
              </small>
            </span>
            <span className="chev right" aria-hidden="true" />
          </button>
        ))}
      </div>

      {confirm ? (
        <div className="confirm row">
          <span className="small">Remove this paper? Your answers are kept.</span>
          <button
            className="btn small-btn danger"
            onClick={async () => {
              await removePaper(packId)
              navigate('/', true)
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
          Remove this paper
        </button>
      )}
    </main>
  )
}
