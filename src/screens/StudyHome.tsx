import { useLiveQuery } from 'dexie-react-hooks'
import { useState, useSyncExternalStore } from 'react'
import { db, todayKey } from '../db/db'
import { IconFlame, IconPlay, IconRedo, IconStar, IconUpload } from '../components/icons'
import { ProgressBar, ReportCard, TopBar, pct } from '../components/ui'
import { importPackText, type ImportReport } from '../lib/importPack'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { useSettings } from '../lib/settings'
import { canInstall, promptInstall, subscribeInstall } from '../lib/pwa'
import {
  currentStreak,
  latestOpenSession,
  startMistakesSession,
  startStarredSession,
  visibleQuestions,
} from '../lib/study'

export const SAMPLE_PACK_URL = './packs/sample-pack.json'

export async function loadSamplePack(): Promise<ImportReport> {
  const res = await fetch(SAMPLE_PACK_URL, { cache: 'no-store' })
  if (!res.ok) throw new Error('Sample pack not found.')
  return importPackText(await res.text(), 'sample-pack.json')
}

export default function StudyHome() {
  const settings = useSettings()
  const [report, setReport] = useState<ImportReport | null>(null)
  const [busy, setBusy] = useState(false)
  const installable = useSyncExternalStore(subscribeInstall, canInstall)

  const data = useLiveQuery(async () => {
    const packCount = await db.packs.count()
    const qs = await visibleQuestions()
    const prog = await db.progress.toArray()
    const pmap = new Map(prog.map((p) => [p.questionId, p]))
    const visible = new Set(qs.map((q) => q.id))
    const bySection = new Map<string, { total: number; seen: number; attempts: number; correct: number }>()
    for (const q of qs) {
      const s = bySection.get(q.section) ?? { total: 0, seen: 0, attempts: 0, correct: 0 }
      s.total++
      const p = pmap.get(q.id)
      if (p && p.attempts > 0) {
        s.seen++
        s.attempts += p.attempts
        s.correct += p.correct
      }
      bySection.set(q.section, s)
    }
    return {
      packCount,
      total: qs.length,
      sections: sortSections([...bySection.keys()]).map((code) => ({ code, ...bySection.get(code)! })),
      open: await latestOpenSession(),
      mistakes: prog.filter((p) => p.inMistakes && visible.has(p.questionId)).length,
      starred: prog.filter((p) => p.starred && visible.has(p.questionId)).length,
      today: (await db.daily.get(todayKey())) ?? { answered: 0, correct: 0 },
      streak: await currentStreak(),
    }
  }, [settings.paper])

  if (!data) return <main className="screen" />

  const go = async (start: () => Promise<string | null>) => {
    const id = await start()
    if (id) navigate(`/session/${id}`)
  }

  const paperLabel = settings.paper === 'both' ? 'Paper I & II' : `Paper ${settings.paper}`

  return (
    <main className="screen">
      <TopBar
        title="CTET Prep"
        sub={`${paperLabel} · ${data.total} questions`}
        right={
          data.streak > 0 ? (
            <span className="streak" title="Days in a row">
              <IconFlame size={20} /> {data.streak}
            </span>
          ) : undefined
        }
      />

      {installable && (
        <section className="card install">
          <img src="./icons/icon-192.png" alt="" />
          <div>
            <b>Install CTET Prep</b>
            <span className="muted small">Opens like an app and works offline.</span>
          </div>
          <button className="btn small-btn primary" onClick={promptInstall}>
            Install
          </button>
        </section>
      )}

      {report && <ReportCard r={report} onClose={() => setReport(null)} />}

      {data.packCount === 0 && (
        <section className="card welcome">
          <h2>Welcome!</h2>
          <p>Add a question pack to start practising. Packs are .json files, usually sent on WhatsApp.</p>
          <div className="stack">
            <button
              className="btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  setReport(await loadSamplePack())
                } catch (e) {
                  alertish(setReport, (e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              <IconPlay size={20} /> Try the sample pack
            </button>
            <button className="btn" onClick={() => navigate('/packs')}>
              <IconUpload size={20} /> Import a pack file
            </button>
          </div>
        </section>
      )}

      {data.open && (
        <section className="card continue">
          <p className="eyebrow">Continue where you left off</p>
          <h2>{data.open.title}</h2>
          <p className="muted">
            {data.open.subtitle ? data.open.subtitle + ' · ' : ''}
            Question {Math.min(data.open.position + 1, data.open.questionIds.length)} of {data.open.questionIds.length}
          </p>
          <ProgressBar value={Object.keys(data.open.answers).length / data.open.questionIds.length} />
          <button className="btn primary block" onClick={() => navigate(`/session/${data.open!.id}`)}>
            <IconPlay size={20} /> Continue
          </button>
        </section>
      )}

      {data.total > 0 && (
        <>
          <div className="today">
            <div>
              <b>{data.today.answered}</b>
              <span>answered today</span>
            </div>
            <div>
              <b>{data.today.answered ? pct(data.today.correct, data.today.answered) + '%' : '–'}</b>
              <span>right today</span>
            </div>
          </div>

          <h2 className="section-title">Choose a section</h2>
          <div className="section-grid">
            {data.sections.map((s) => {
              const info = sectionInfo(s.code)
              return (
                <button key={s.code} className="section-card" onClick={() => navigate(`/section/${s.code}`)}>
                  <span className="sc-name">{info.name}</span>
                  <span className="sc-meta">
                    {s.total} questions · {s.seen} done
                  </span>
                  <ProgressBar value={s.total ? s.seen / s.total : 0} label={`${info.name} progress`} />
                  <span className="sc-acc">{s.attempts ? `${pct(s.correct, s.attempts)}% right` : 'Not started'}</span>
                </button>
              )
            })}
          </div>

          <div className="quick-row">
            <button className="quick" disabled={!data.mistakes} onClick={() => go(() => startMistakesSession())}>
              <IconRedo size={22} />
              <span>
                <b>Practise mistakes</b>
                <small>{data.mistakes ? `${data.mistakes} to fix` : 'None yet'}</small>
              </span>
            </button>
            <button className="quick" disabled={!data.starred} onClick={() => go(startStarredSession)}>
              <IconStar size={22} />
              <span>
                <b>Starred</b>
                <small>{data.starred ? `${data.starred} saved` : 'None yet'}</small>
              </span>
            </button>
          </div>
        </>
      )}
    </main>
  )
}

function alertish(set: (r: ImportReport) => void, message: string) {
  set({ status: 'failed', added: 0, updated: 0, removed: 0, skipped: [], message })
}
