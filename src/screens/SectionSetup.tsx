import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { Segmented, TopBar, pct, plural } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo } from '../lib/sections'
import { useSettings } from '../lib/settings'
import {
  RANDOM_SET_SIZE,
  matchesFilter,
  progressMap,
  startSectionSession,
  tally,
  visibleQuestions,
  type KindFilter,
  type SectionFilter,
  type Which,
} from '../lib/study'
import { openMistakes } from './MistakesScreen'

export default function SectionSetup({ code }: { code: string }) {
  const info = sectionInfo(code)
  const settings = useSettings()
  const [kind, setKind] = useState<KindFilter>('all')
  const [topic, setTopic] = useState<string | null>(null)
  const [packId, setPackId] = useState<string | null>(null)

  const data = useLiveQuery(async () => {
    const all = (await visibleQuestions()).filter((q) => q.section === code)
    const inUse = new Set(all.map((q) => q.packId))
    const packs = (await db.packs.toArray()).filter((p) => inUse.has(p.packId))
    return { all, packs, progress: await progressMap() }
  }, [code, settings.paper])

  if (!data) return <main className="screen" />

  const totals = tally(data.all, data.progress)
  const inPack = data.all.filter((q) => !packId || q.packId === packId)
  const ofKind = (k: KindFilter) => inPack.filter((q) => k === 'all' || q.kind === k)
  const topics = [...new Set(ofKind(kind).map((q) => q.topic).filter((t): t is string => !!t))].sort()
  const filter: SectionFilter = { section: code, kind, topic: topic && topics.includes(topic) ? topic : null, packId }
  const pool = data.all.filter((q) => matchesFilter(q, filter))
  const now = tally(pool, data.progress)
  const unseen = now.total - now.seen

  const start = async (which: Which) => {
    const id = await startSectionSession(filter, which)
    if (id) navigate(`/session/${id}`)
  }

  return (
    <main className="screen">
      <TopBar
        title={info.name}
        sub={`${totals.seen} of ${plural(totals.total, 'question')} done${
          totals.attempts ? ` · ${pct(totals.correct, totals.attempts)}% right` : ''
        }`}
        back="/"
      />

      {data.all.length === 0 ? (
        <section className="card empty">
          <h2>No questions yet</h2>
          <p className="muted">None of your packs has questions for this section.</p>
          <button className="btn primary" onClick={() => navigate('/packs')}>
            Get packs
          </button>
        </section>
      ) : (
        <>
          <div className="stack">
            <button className="btn primary big" disabled={!unseen} onClick={() => start('unseen')}>
              <span>New questions</span>
              <small>{unseen ? `${unseen} you have not tried` : 'You have tried them all'}</small>
            </button>
            <div className="pair">
              <button className="btn big" disabled={!pool.length} onClick={() => start('random')}>
                <span>Quick set</span>
                <small>{Math.min(RANDOM_SET_SIZE, pool.length)} at random</small>
              </button>
              <button className="btn big" disabled={!pool.length} onClick={() => start('all')}>
                <span>All questions</span>
                <small>{pool.length}, shuffled</small>
              </button>
            </div>
            {now.mistakes > 0 && (
              <button className="btn big bad" onClick={() => start('mistakes')}>
                <span>Fix mistakes</span>
                <small>{plural(now.mistakes, 'question')} you got wrong</small>
              </button>
            )}
          </div>

          <h2 className="section-title">Narrow it down</h2>
          <Segmented
            label="Question type"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'all', label: 'All', sub: String(ofKind('all').length) },
              { value: 'content', label: 'Content', sub: String(ofKind('content').length) },
              { value: 'pedagogy', label: 'Pedagogy', sub: String(ofKind('pedagogy').length) },
            ]}
          />

          {data.packs.length > 1 && (
            <label className="field">
              <span>Pack</span>
              <select className="text-input" value={packId ?? ''} onChange={(e) => setPackId(e.target.value || null)}>
                <option value="">All packs</option>
                {data.packs.map((p) => (
                  <option key={p.packId} value={p.packId}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {topics.length > 1 && (
            <div>
              <h3 className="label">Topic</h3>
              <div className="chips">
                <button className={'chip' + (!filter.topic ? ' on' : '')} onClick={() => setTopic(null)}>
                  All topics
                </button>
                {topics.map((t) => (
                  <button key={t} className={'chip' + (filter.topic === t ? ' on' : '')} onClick={() => setTopic(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {totals.mistakes > 0 && (
            <button className="link-btn" onClick={() => openMistakes('section', code)}>
              See the mistakes in this section ({totals.mistakes})
            </button>
          )}
        </>
      )}
    </main>
  )
}
