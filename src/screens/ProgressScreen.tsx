import { useLiveQuery } from 'dexie-react-hooks'
import { db, todayKey } from '../db/db'
import { IconFlame } from '../components/icons'
import { ProgressBar, Segmented, TopBar, pct, plural } from '../components/ui'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { updateSettings, useSettings } from '../lib/settings'
import { currentStreak, progressMap, tally, tallyBy, visibleQuestions } from '../lib/study'

const WEAK_MIN_ATTEMPTS = 3
const WEAK_BELOW = 60
const RECENT = 8

export default function ProgressScreen() {
  const settings = useSettings()
  const by = settings.groupBy

  const data = useLiveQuery(async () => {
    const qs = await visibleQuestions()
    const progress = await progressMap()
    const packs = new Map((await db.packs.toArray()).map((p) => [p.packId, p.title]))

    const weak = [...tallyBy(qs, progress, (q) => (q.topic ? `${q.section}|${q.topic}` : undefined))]
      .map(([k, t]) => ({ section: k.split('|')[0], name: k.slice(k.indexOf('|') + 1), acc: pct(t.correct, t.attempts), ...t }))
      .filter((t) => t.attempts >= WEAK_MIN_ATTEMPTS && t.acc < WEAK_BELOW)
      .sort((a, b) => a.acc - b.acc)

    const days = new Map((await db.daily.toArray()).map((d) => [d.date, d.answered]))
    const last7: { date: string; answered: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = todayKey(d)
      last7.push({ date: key, answered: days.get(key) ?? 0 })
    }

    const finished = await db.sessions
      .orderBy('updatedAt')
      .reverse()
      .filter((s) => !!s.finished)
      .limit(RECENT)
      .toArray()
    const answerOf = new Map((await db.questions.toArray()).map((q) => [q.id, q.answer]))
    const recent = finished
      .map((s) => {
        const ids = s.questionIds.filter((id) => answerOf.has(id))
        const counted = s.mode === 'test' ? ids : ids.filter((id) => s.answers[id])
        return { ...s, right: counted.filter((id) => s.answers[id] === answerOf.get(id)).length, outOf: counted.length }
      })
      .filter((s) => s.outOf > 0)

    const bySection = tallyBy(qs, progress, (q) => q.section)
    const byPack = tallyBy(qs, progress, (q) => q.packId)
    return {
      all: tally(qs, progress),
      section: sortSections([...bySection.keys()]).map((k) => ({ key: k, name: sectionInfo(k).name, to: `/section/${k}`, ...bySection.get(k)! })),
      pack: [...byPack]
        .map(([k, t]) => ({ key: k, name: packs.get(k) ?? k, to: `/pack/${k}`, ...t }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      weak,
      last7,
      recent,
      streak: await currentStreak(),
    }
  }, [settings.paper])

  if (!data) return <main className="screen" />
  const maxDay = Math.max(1, ...data.last7.map((d) => d.answered))
  const backupDue = Date.now() - settings.lastBackupAt > 14 * 864e5 && data.all.seen >= 20

  return (
    <main className="screen">
      <TopBar title="Progress" />

      <div className="stat-row">
        <div className="stat">
          <b>{data.all.seen}</b>
          <span>of {data.all.total} done</span>
        </div>
        <div className="stat">
          <b>{data.all.attempts ? pct(data.all.correct, data.all.attempts) + '%' : '–'}</b>
          <span>answers right</span>
        </div>
        <div className="stat">
          <b>
            <IconFlame size={20} /> {data.streak}
          </b>
          <span>day streak</span>
        </div>
      </div>

      {backupDue && (
        <section className="card new-packs">
          <div>
            <b>Back up your progress</b>
            <span className="muted small">
              {settings.lastBackupAt ? 'It has been more than two weeks.' : 'It is only on this device so far.'}
            </span>
          </div>
          <button className="btn small-btn" onClick={() => navigate('/data')}>
            Back up
          </button>
        </section>
      )}

      <section className="card">
        <h2>Last 7 days</h2>
        <div className="week" aria-label="Questions answered per day, last 7 days">
          {data.last7.map((d) => (
            <div key={d.date} className="day">
              <span className="day-n">{d.answered || ''}</span>
              <div className="day-bar" style={{ height: `${(d.answered / maxDay) * 64 + 2}px` }} />
              <span className="day-l">
                {new Date(d.date + 'T12:00').toLocaleDateString('en-IN', { weekday: 'narrow' })}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <Segmented
          label="Break down by"
          value={by}
          onChange={(v) => updateSettings({ groupBy: v })}
          options={[
            { value: 'section', label: 'By section' },
            { value: 'pack', label: 'By pack' },
          ]}
        />
        {data[by].length === 0 && <p className="muted">Add a question pack to see your progress.</p>}
        <ul className="sec-progress">
          {data[by].map((s) => (
            <li key={s.key}>
              <button onClick={() => navigate(s.to)}>
                <span className="row between">
                  <span>{s.name}</span>
                  <b>{s.attempts ? `${pct(s.correct, s.attempts)}% right` : '–'}</b>
                </span>
                <ProgressBar value={s.total ? s.seen / s.total : 0} label={`${s.name} done`} />
                <span className="row between small muted">
                  <span>
                    {s.seen} of {s.total} done
                  </span>
                  {s.mistakes > 0 && <span className="sc-bad">{plural(s.mistakes, 'mistake')} to fix</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {data.weak.length > 0 && (
        <section className="card">
          <h2>Topics to revise</h2>
          <p className="muted small">
            Below {WEAK_BELOW}% right, after at least {WEAK_MIN_ATTEMPTS} answers
          </p>
          <ul className="weak">
            {data.weak.map((t) => (
              <li key={t.section + t.name}>
                <span>
                  {t.name} <small className="muted">· {sectionInfo(t.section).short}</small>
                </span>
                <b>{t.acc}%</b>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.recent.length > 0 && (
        <>
          <h2 className="section-title">Recent sessions</h2>
          <div className="list">
            {data.recent.map((s) => (
              <button key={s.id} className="list-row" onClick={() => navigate(`/session/${s.id}`)}>
                <span className="row-text">
                  {s.title}
                  <small className="muted">
                    {new Date(s.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    {s.subtitle ? ` · ${s.subtitle}` : ''}
                  </small>
                </span>
                <b>
                  {s.right}/{s.outOf}
                </b>
              </button>
            ))}
          </div>
        </>
      )}
    </main>
  )
}
