import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { QuestionReview } from '../components/QuestionReview'
import { Segmented, TopBar } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { updateSettings, useSettings } from '../lib/settings'
import { mistakeItems, removeFromMistakes, startMistakesSession, type MistakeItem } from '../lib/study'

export default function MistakesScreen() {
  const by = useSettings().groupBy
  const [open, setOpen] = useState<string | null>(null)

  const data = useLiveQuery(async () => {
    const papers = new Map((await db.packs.toArray()).map((p) => [p.packId, p.title]))
    return { items: await mistakeItems(), papers }
  }, [])

  if (!data) return <main className="screen" />
  const { items } = data

  const name = (key: string) => (by === 'section' ? sectionInfo(key).name : (data.papers.get(key) ?? key))
  const groups = new Map<string, MistakeItem[]>()
  for (const i of items) {
    const key = by === 'section' ? i.q.section : i.q.packId
    groups.set(key, [...(groups.get(key) ?? []), i])
  }
  const keys = [...groups.keys()]
  const ordered = by === 'section' ? sortSections(keys) : keys.sort((a, b) => name(a).localeCompare(name(b)))

  const start = async (label: string, list: MistakeItem[]) => {
    const id = await startMistakesSession(label, list.map((i) => i.q))
    if (id) navigate(`/session/${id}`)
  }

  return (
    <main className="screen">
      <TopBar title="Mistakes" />

      {items.length === 0 ? (
        <section className="card empty">
          <h2>No mistakes to fix</h2>
          <p className="muted">Questions you get wrong appear here. Get one right twice in a row and it goes away.</p>
        </section>
      ) : (
        <>
          <button className="btn primary block" onClick={() => start('All', items)}>
            Practise all {items.length}
          </button>

          <Segmented
            label="Group by"
            value={by}
            onChange={(v) => {
              updateSettings({ groupBy: v })
              setOpen(null)
            }}
            options={[
              { value: 'section', label: 'By section' },
              { value: 'pack', label: 'By paper' },
            ]}
          />

          {ordered.map((key) => {
            const list = groups.get(key)!
            const isOpen = open === key
            return (
              <section key={key} className="card group">
                <button className="group-toggle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
                  <span className="chev" aria-hidden="true" />
                  <b className="group-text">{name(key)}</b>
                  <span className="count">{list.length}</span>
                </button>
                {isOpen && (
                  <>
                    <button className="btn block" onClick={() => start(name(key), list)}>
                      Practise these {list.length}
                    </button>
                    <ul className="review-list">
                      {list.map(({ q, p }) => (
                        <QuestionReview
                          key={q.id}
                          q={q}
                          chosen={p.lastChosen}
                          meta={by === 'section' ? data.papers.get(q.packId) : sectionInfo(q.section).short}
                          actions={
                            <button className="btn small-btn" onClick={() => removeFromMistakes(q.id)}>
                              Remove from mistakes
                            </button>
                          }
                        />
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )
          })}
        </>
      )}
    </main>
  )
}
