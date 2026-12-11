import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { Segmented, TopBar, pct } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo } from '../lib/sections'
import { useSettings } from '../lib/settings'
import { RANDOM_SET_SIZE, sectionPool, startSectionSession, type KindFilter, type Which } from '../lib/study'

export default function SectionSetup({ code }: { code: string }) {
  const info = sectionInfo(code)
  const settings = useSettings()
  const [kind, setKind] = useState<KindFilter>('all')
  const [topic, setTopic] = useState<string | null>(null)

  const data = useLiveQuery(async () => {
    const all = await sectionPool({ section: code, kind: 'all', topic: null })
    const prog = await db.progress.bulkGet(all.map((q) => q.id))
    const seen = new Set(all.filter((_, i) => prog[i] && prog[i]!.attempts > 0).map((q) => q.id))
    const attempts = prog.reduce((a, p) => a + (p?.attempts ?? 0), 0)
    const correct = prog.reduce((a, p) => a + (p?.correct ?? 0), 0)
    return { all, seen, attempts, correct }
  }, [code, settings.paper])

  if (!data) return <main className="screen" />

  const kindPool = data.all.filter((q) => kind === 'all' || q.kind === kind)
  const topics = [...new Set(kindPool.map((q) => q.topic).filter((t): t is string => !!t))].sort()
  const activeTopic = topic && topics.includes(topic) ? topic : null
  const pool = kindPool.filter((q) => !activeTopic || q.topic === activeTopic)
  const unseen = pool.filter((q) => !data.seen.has(q.id)).length
  const counts = {
    all: data.all.length,
    content: data.all.filter((q) => q.kind === 'content').length,
    pedagogy: data.all.filter((q) => q.kind === 'pedagogy').length,
  }

  const start = async (which: Which) => {
    const id = await startSectionSession({ section: code, kind, topic: activeTopic }, which)
    if (id) navigate(`/session/${id}`)
  }

  return (
    <main className="screen">
      <TopBar
        title={info.name}
        sub={`${data.all.length} questions${data.attempts ? ` · ${pct(data.correct, data.attempts)}% right so far` : ''}`}
        back="/"
      />

      {data.all.length === 0 ? (
        <p className="card muted">No questions for this section yet. Import a pack that includes it.</p>
      ) : (
        <>
          <h2 className="label">Question type</h2>
          <Segmented
            label="Question type"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'all', label: 'All', sub: String(counts.all) },
              { value: 'content', label: 'Content', sub: String(counts.content) },
              { value: 'pedagogy', label: 'Pedagogy', sub: String(counts.pedagogy) },
            ]}
          />

          {topics.length > 0 && (
            <>
              <h2 className="label">Topic</h2>
              <div className="chips">
                <button className={'chip' + (!activeTopic ? ' on' : '')} onClick={() => setTopic(null)}>
                  All topics
                </button>
                {topics.map((t) => (
                  <button key={t} className={'chip' + (activeTopic === t ? ' on' : '')} onClick={() => setTopic(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="stack start-buttons">
            <button className="btn primary big" disabled={!unseen} onClick={() => start('unseen')}>
              <span>New questions</span>
              <small>{unseen ? `${unseen} you have not tried` : 'You have tried them all'}</small>
            </button>
            <button className="btn big" disabled={!pool.length} onClick={() => start('all')}>
              <span>All questions</span>
              <small>{pool.length} in random order</small>
            </button>
            <button className="btn big" disabled={!pool.length} onClick={() => start('random')}>
              <span>Quick set</span>
              <small>{Math.min(RANDOM_SET_SIZE, pool.length)} random questions</small>
            </button>
          </div>
        </>
      )}
    </main>
  )
}
