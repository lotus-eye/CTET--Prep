import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Segmented, TopBar, plural } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { useSettings } from '../lib/settings'
import { startTest, visibleQuestions } from '../lib/study'

type Size = '15' | '30' | '60' | '150'

/** Sections ticked to begin with. Other sections can still be added. */
const PAPER_SECTIONS = {
  I: ['CDP', 'MATH', 'EVS', 'ENG', 'HIN'],
  II: ['CDP', 'MATH', 'SCI', 'ENG', 'HIN'],
}

export default function TestSetup() {
  const settings = useSettings()
  const [size, setSize] = useState<Size>('30')
  const [timed, setTimed] = useState(true)
  const [picked, setPicked] = useState<string[] | null>(null)

  const counts = useLiveQuery(async () => {
    const m = new Map<string, number>()
    for (const q of await visibleQuestions()) m.set(q.section, (m.get(q.section) ?? 0) + 1)
    return m
  }, [settings.paper])

  if (!counts) return <main className="screen" />

  const sections = sortSections([...counts.keys()])
  const usual = settings.paper === 'both' ? sections : sections.filter((s) => PAPER_SECTIONS[settings.paper as 'I' | 'II'].includes(s))
  const chosen = picked ?? (usual.length ? usual : sections)
  const available = chosen.reduce((n, s) => n + (counts.get(s) ?? 0), 0)
  const total = Math.min(Number(size), available)

  return (
    <main className="screen">
      <TopBar title="Mock test" sub="Answers are shown only at the end" back="/" />

      {sections.length === 0 ? (
        <section className="card empty">
          <h2>No questions yet</h2>
          <p className="muted">Add a question pack first.</p>
          <button className="btn primary" onClick={() => navigate('/packs')}>
            Get packs
          </button>
        </section>
      ) : (
        <>
          <section className="card">
            <h2>Sections</h2>
            <div className="chips">
              {sections.map((s) => {
                const on = chosen.includes(s)
                return (
                  <button
                    key={s}
                    className={'chip' + (on ? ' on' : '')}
                    aria-pressed={on}
                    onClick={() => setPicked(on ? chosen.filter((x) => x !== s) : [...chosen, s])}
                  >
                    {sectionInfo(s).short} {counts.get(s)}
                  </button>
                )
              })}
            </div>
          </section>

          <section className="card">
            <h2>Number of questions</h2>
            <Segmented<Size>
              label="Number of questions"
              value={size}
              onChange={setSize}
              options={[
                { value: '15', label: '15' },
                { value: '30', label: '30' },
                { value: '60', label: '60' },
                { value: '150', label: '150', sub: 'full paper' },
              ]}
            />
            {available < Number(size) && (
              <p className="muted small">
                Your packs have {plural(available, 'question')} for these sections, so the test will use{' '}
                {available === 1 ? 'that one' : `all ${available}`}.
              </p>
            )}
            <label className="toggle">
              <span>
                <b>Timed</b>
                <small className="muted">One minute per question, like the exam. The clock does not pause.</small>
              </span>
              <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
            </label>
          </section>

          <button
            className="btn primary block"
            disabled={total === 0}
            onClick={async () => {
              const id = await startTest(chosen, total, timed)
              if (id) navigate(`/session/${id}`)
            }}
          >
            {total === 0 ? 'Choose a section' : `Start test: ${plural(total, 'question')}${timed ? `, ${total} min` : ''}`}
          </button>
        </>
      )}
    </main>
  )
}
