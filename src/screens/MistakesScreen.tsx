import { useLiveQuery } from 'dexie-react-hooks'
import { db, type QuestionRow } from '../db/db'
import { IconPlay, IconTrash } from '../components/icons'
import { TopBar } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { useSettings } from '../lib/settings'
import { removeFromMistakes, startMistakesSession, startStarredSession, visiblePackIds } from '../lib/study'

export default function MistakesScreen() {
  const settings = useSettings()
  const data = useLiveQuery(async () => {
    const ids = await visiblePackIds()
    const rows = await db.progress.where('inMistakes').equals(1).toArray()
    const starredCount = (await db.progress.where('starred').equals(1).toArray()).length
    const qs = await db.questions.bulkGet(rows.map((r) => r.questionId))
    const items = rows
      .map((p, i) => ({ p, q: qs[i] }))
      .filter((x): x is { p: (typeof rows)[number]; q: QuestionRow } => !!x.q && ids.has(x.q.packId))
      .sort((a, b) => b.p.lastAnsweredAt - a.p.lastAnsweredAt)
    const bySection = new Map<string, number>()
    for (const { q } of items) bySection.set(q.section, (bySection.get(q.section) ?? 0) + 1)
    return {
      items,
      sections: sortSections([...bySection.keys()]).map((c) => ({ code: c, n: bySection.get(c)! })),
      starredCount,
    }
  }, [settings.paper])

  if (!data) return <main className="screen" />

  const start = async (section?: string) => {
    const id = await startMistakesSession(section)
    if (id) navigate(`/session/${id}`)
  }

  return (
    <main className="screen">
      <TopBar title="Mistakes" sub={data.items.length ? `${data.items.length} question${data.items.length === 1 ? '' : 's'} to fix` : undefined} />

      {data.items.length === 0 ? (
        <section className="card empty">
          <h2>No mistakes right now</h2>
          <p className="muted">
            Questions you get wrong appear here. Answer one correctly twice in a row and it leaves the list.
          </p>
        </section>
      ) : (
        <>
          <button className="btn primary block" onClick={() => start()}>
            <IconPlay size={20} /> Practise all {data.items.length}
          </button>

          {data.sections.length > 1 && (
            <div className="list">
              {data.sections.map((s) => (
                <button key={s.code} className="list-row" onClick={() => start(s.code)}>
                  <span>{sectionInfo(s.code).name}</span>
                  <b className="count">{s.n}</b>
                </button>
              ))}
            </div>
          )}

          <h2 className="section-title">Questions</h2>
          <ul className="mistake-list">
            {data.items.map(({ p, q }) => (
              <li key={q.id} className="mistake">
                <div>
                  <p className="m-meta">
                    {sectionInfo(q.section).short} · wrong {p.wrongCount}×
                    {p.correctStreak > 0 ? ` · ${p.correctStreak} of 2 right` : ''}
                  </p>
                  <p className="m-text">{q.question}</p>
                </div>
                <button
                  className="icon-btn"
                  aria-label="Remove from mistakes"
                  title="Remove from mistakes"
                  onClick={() => removeFromMistakes(q.id)}
                >
                  <IconTrash size={20} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {data.starredCount > 0 && (
        <button
          className="btn block"
          onClick={async () => {
            const id = await startStarredSession()
            if (id) navigate(`/session/${id}`)
          }}
        >
          Practise starred questions ({data.starredCount})
        </button>
      )}
    </main>
  )
}
