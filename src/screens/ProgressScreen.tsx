import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { db, todayKey } from '../db/db'
import { IconDownload, IconFlame, IconUpload } from '../components/icons'
import { ProgressBar, TopBar, pct } from '../components/ui'
import { exportBackup, restoreBackup } from '../lib/backup'
import { sectionInfo, sortSections } from '../lib/sections'
import { useSettings } from '../lib/settings'
import { currentStreak, visibleQuestions } from '../lib/study'

const WEAK_MIN_ATTEMPTS = 3
const WEAK_BELOW = 60

export default function ProgressScreen() {
  const settings = useSettings()
  const [msg, setMsg] = useState<string | null>(null)
  const restoreInput = useRef<HTMLInputElement>(null)

  const data = useLiveQuery(async () => {
    const qs = await visibleQuestions()
    const prog = new Map((await db.progress.toArray()).map((p) => [p.questionId, p]))
    const sec = new Map<string, { total: number; seen: number; att: number; ok: number }>()
    const topic = new Map<string, { section: string; att: number; ok: number }>()
    let seen = 0
    let att = 0
    let ok = 0
    for (const q of qs) {
      const s = sec.get(q.section) ?? { total: 0, seen: 0, att: 0, ok: 0 }
      s.total++
      const p = prog.get(q.id)
      if (p && p.attempts) {
        s.seen++
        s.att += p.attempts
        s.ok += p.correct
        seen++
        att += p.attempts
        ok += p.correct
        if (q.topic) {
          const key = `${q.section}|${q.topic}`
          const t = topic.get(key) ?? { section: q.section, att: 0, ok: 0 }
          t.att += p.attempts
          t.ok += p.correct
          topic.set(key, t)
        }
      }
      sec.set(q.section, s)
    }
    const weak = [...topic.entries()]
      .map(([k, t]) => ({ name: k.split('|')[1], ...t, acc: pct(t.ok, t.att) }))
      .filter((t) => t.att >= WEAK_MIN_ATTEMPTS && t.acc < WEAK_BELOW)
      .sort((a, b) => a.acc - b.acc)
    const days = (await db.daily.toArray()).sort((a, b) => a.date.localeCompare(b.date))
    const last7: { date: string; answered: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = todayKey(d)
      last7.push({ date: key, answered: days.find((x) => x.date === key)?.answered ?? 0 })
    }
    return {
      total: qs.length,
      seen,
      att,
      ok,
      sections: sortSections([...sec.keys()]).map((c) => ({ code: c, ...sec.get(c)! })),
      weak,
      last7,
      streak: await currentStreak(),
      flags: await db.flags.count(),
    }
  }, [settings.paper])

  if (!data) return <main className="screen" />
  const maxDay = Math.max(1, ...data.last7.map((d) => d.answered))
  const backupDue = Date.now() - settings.lastBackupAt > 14 * 864e5 && data.att > 0

  return (
    <main className="screen">
      <TopBar title="Progress" />

      <div className="stat-row">
        <div className="stat">
          <b>{data.seen}</b>
          <span>of {data.total} done</span>
        </div>
        <div className="stat">
          <b>{data.att ? pct(data.ok, data.att) + '%' : '–'}</b>
          <span>answers right</span>
        </div>
        <div className="stat">
          <b>
            <IconFlame size={20} /> {data.streak}
          </b>
          <span>day streak</span>
        </div>
      </div>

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
        <h2>By section</h2>
        {data.sections.length === 0 && <p className="muted">Import a pack to see your progress.</p>}
        <ul className="sec-progress">
          {data.sections.map((s) => (
            <li key={s.code}>
              <div className="row between">
                <span>{sectionInfo(s.code).name}</span>
                <b>{s.att ? `${pct(s.ok, s.att)}%` : '–'}</b>
              </div>
              <ProgressBar value={s.total ? s.seen / s.total : 0} label={`${sectionInfo(s.code).name} done`} />
              <span className="muted small">
                {s.seen} of {s.total} done
              </span>
            </li>
          ))}
        </ul>
      </section>

      {data.weak.length > 0 && (
        <section className="card">
          <h2>Topics to revise</h2>
          <p className="muted small">Below {WEAK_BELOW}% right (at least {WEAK_MIN_ATTEMPTS} answers)</p>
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

      <section className="card">
        <h2>Backup</h2>
        <p className="muted small">
          Saves your progress, mistakes, stars and reports to one file. Keep it in WhatsApp or Drive.
          {data.flags > 0 && ` Includes ${data.flags} question report${data.flags > 1 ? 's' : ''}.`}
        </p>
        {backupDue && <p className="note">It has been a while since your last backup.</p>}
        {settings.lastBackupAt > 0 && (
          <p className="muted small">Last backup: {new Date(settings.lastBackupAt).toLocaleDateString('en-IN')}</p>
        )}
        <div className="stack">
          <button
            className="btn primary block"
            onClick={async () => {
              const how = await exportBackup()
              setMsg(how === 'shared' ? 'Backup ready.' : 'Backup file downloaded.')
            }}
          >
            <IconDownload size={20} /> Export backup
          </button>
          <button className="btn block" onClick={() => restoreInput.current?.click()}>
            <IconUpload size={20} /> Restore from backup
          </button>
          <input
            ref={restoreInput}
            type="file"
            accept=".json,application/json"
            hidden
            data-testid="restore-input"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                setMsg(await restoreBackup(await f.text()))
              } catch (err) {
                setMsg((err as Error).message)
              }
              e.target.value = ''
            }}
          />
        </div>
        {msg && <p className="report neutral">{msg}</p>}
      </section>
    </main>
  )
}
