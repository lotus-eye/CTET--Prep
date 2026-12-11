import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { IconPlay } from '../components/icons'
import { QuestionReview } from '../components/QuestionReview'
import { Segmented, TopBar } from '../components/ui'
import { navigate, useRoute } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { updateSettings, useSettings } from '../lib/settings'
import {
  MISTAKE_CLEAR_STREAK,
  inView,
  putBackInMistakes,
  removeFromMistakes,
  reviseItems,
  startReviseSession,
  toggleStar,
  type ReviseItem,
  type ReviseView,
} from '../lib/study'

const EMPTY: Record<ReviseView, { title: string; text: string }> = {
  mistakes: {
    title: 'No mistakes to fix',
    text: 'Questions you get wrong appear here. Answer one correctly twice in a row and it moves to Fixed.',
  },
  fixed: { title: 'Nothing fixed yet', text: 'Mistakes you have since got right twice in a row are kept here.' },
  starred: { title: 'No starred questions', text: 'Tap the star on any question to keep it here.' },
}

export default function MistakesScreen() {
  const settings = useSettings()
  const route = useRoute()
  const by = settings.groupBy
  const [view, setView] = useState<ReviseView>(route.query.get('view') === 'starred' ? 'starred' : 'mistakes')
  const [open, setOpen] = useState<string | null>(route.query.get('open'))
  // Second filter inside the open group: a pack when grouped by section, a section when grouped by pack.
  const [sub, setSub] = useState<string | null>(null)

  const data = useLiveQuery(async () => {
    const packs = new Map((await db.packs.toArray()).map((p) => [p.packId, p.title]))
    return { items: await reviseItems(), packs }
  }, [settings.paper])

  if (!data) return <main className="screen" />

  const bySection = (i: ReviseItem) => i.q.section
  const byPack = (i: ReviseItem) => i.q.packId
  const sectionName = (code: string) => sectionInfo(code).name
  const packName = (id: string) => data.packs.get(id) ?? id
  const groupOf = by === 'section' ? bySection : byPack
  const subOf = by === 'section' ? byPack : bySection
  const groupName = by === 'section' ? sectionName : packName
  const subName = by === 'section' ? packName : sectionName

  const orderKeys = (keys: string[], kind: 'section' | 'pack') =>
    kind === 'section' ? sortSections(keys) : keys.sort((a, b) => packName(a).localeCompare(packName(b)))
  const split = (list: ReviseItem[], key: (i: ReviseItem) => string, kind: 'section' | 'pack') => {
    const m = new Map<string, ReviseItem[]>()
    for (const i of list) m.set(key(i), [...(m.get(key(i)) ?? []), i])
    return orderKeys([...m.keys()], kind).map((k) => ({ key: k, items: m.get(k)! }))
  }

  const count = (v: ReviseView) => data.items.filter((i) => inView(i.p, v)).length
  const items = data.items.filter((i) => inView(i.p, view))
  const groups = split(items, groupOf, by)

  const start = async (label: string, list: ReviseItem[]) => {
    const id = await startReviseSession(view, label, list.map((i) => i.q))
    if (id) navigate(`/session/${id}`)
  }

  const meta = ({ p, q }: ReviseItem) =>
    [
      by === 'pack' ? sectionInfo(q.section).short : null,
      q.topic,
      p.wrongCount ? `wrong ${p.wrongCount}×` : null,
      view === 'mistakes' && p.correctStreak > 0 ? `${p.correctStreak} of ${MISTAKE_CLEAR_STREAK} right` : null,
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <main className="screen">
      <TopBar title="Mistakes" sub="Review and practise what you got wrong" />

      <Segmented<ReviseView>
        label="Show"
        value={view}
        onChange={(v) => {
          setView(v)
          setSub(null)
        }}
        options={[
          { value: 'mistakes', label: 'To fix', sub: String(count('mistakes')) },
          { value: 'fixed', label: 'Fixed', sub: String(count('fixed')) },
          { value: 'starred', label: 'Starred', sub: String(count('starred')) },
        ]}
      />

      {items.length === 0 ? (
        <section className="card empty">
          <h2>{EMPTY[view].title}</h2>
          <p className="muted">{EMPTY[view].text}</p>
        </section>
      ) : (
        <>
          <button className="btn primary block" onClick={() => start('All sections', items)}>
            <IconPlay size={20} /> Practise all {items.length}
          </button>

          <div className="group-by">
            <span id="group-by-label">Group by</span>
            <Segmented
              label="Group by"
              value={by}
              onChange={(v) => {
                updateSettings({ groupBy: v })
                setOpen(null)
                setSub(null)
              }}
              options={[
                { value: 'section', label: 'Section' },
                { value: 'pack', label: 'Pack' },
              ]}
            />
          </div>

          {groups.map((g) => {
            const isOpen = open === g.key
            const parts = split(g.items, subOf, by === 'section' ? 'pack' : 'section')
            const activeSub = isOpen && parts.some((p) => p.key === sub) ? sub : null
            const shown = activeSub ? g.items.filter((i) => subOf(i) === activeSub) : g.items
            return (
              <section key={g.key} className="card group">
                <div className="group-head">
                  <button
                    className="group-toggle"
                    aria-expanded={isOpen}
                    onClick={() => {
                      setOpen(isOpen ? null : g.key)
                      setSub(null)
                    }}
                  >
                    <span className="chev" aria-hidden="true" />
                    <span className="group-text">
                      <b>{groupName(g.key)}</b>
                      <small>
                        {parts.length === 1
                          ? subName(parts[0].key)
                          : parts.map((p) => `${subName(p.key)} (${p.items.length})`).join(', ')}
                      </small>
                    </span>
                    <span className={'count ' + view}>{g.items.length}</span>
                  </button>
                  <button
                    className="btn small-btn"
                    aria-label={`Practise ${groupName(g.key)}`}
                    onClick={() =>
                      start(activeSub ? `${groupName(g.key)} · ${subName(activeSub)}` : groupName(g.key), shown)
                    }
                  >
                    {activeSub ? `Practise ${shown.length}` : 'Practise'}
                  </button>
                </div>
                {isOpen && (
                  <>
                    {parts.length > 1 && (
                      <div className="chips">
                        <button className={'chip' + (!activeSub ? ' on' : '')} onClick={() => setSub(null)}>
                          All {g.items.length}
                        </button>
                        {parts.map((p) => (
                          <button
                            key={p.key}
                            className={'chip' + (activeSub === p.key ? ' on' : '')}
                            onClick={() => setSub(p.key)}
                          >
                            {subName(p.key)} {p.items.length}
                          </button>
                        ))}
                      </div>
                    )}
                    <ul className="review-list">
                      {shown.map((i) => (
                        <QuestionReview
                          key={i.q.id}
                          q={i.q}
                          chosen={i.p.lastChosen}
                          meta={meta(i)}
                          actions={
                            view === 'mistakes' ? (
                              <button className="btn small-btn" onClick={() => removeFromMistakes(i.q.id)}>
                                Mark as fixed
                              </button>
                            ) : view === 'fixed' ? (
                              <button className="btn small-btn" onClick={() => putBackInMistakes(i.q.id)}>
                                Put back in To fix
                              </button>
                            ) : (
                              <button className="btn small-btn" onClick={() => toggleStar(i.q.id)}>
                                Remove star
                              </button>
                            )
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

/** Open the Mistakes screen at one section or pack. */
export function openMistakes(by: 'section' | 'pack', key: string) {
  updateSettings({ groupBy: by })
  navigate(`/mistakes?open=${encodeURIComponent(key)}`)
}
