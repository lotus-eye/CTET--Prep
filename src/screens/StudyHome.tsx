import { useLiveQuery } from 'dexie-react-hooks'
import { useState, useSyncExternalStore } from 'react'
import { db, todayKey } from '../db/db'
import { IconClock, IconClose, IconDownload, IconFlame, IconPlay, IconRedo, IconStar, IconUpload } from '../components/icons'
import { ProgressBar, ReportCard, Segmented, TopBar, pct, plural } from '../components/ui'
import { downloadPack, isPostponed, postpone, useCatalog, usePendingPacks, type CatalogEntry } from '../lib/catalog'
import { isAddingDefaultPack, subscribeDefaultPack } from '../lib/defaultPack'
import type { ImportReport } from '../lib/importPack'
import { navigate } from '../lib/router'
import { sectionInfo, sortSections } from '../lib/sections'
import { updateSettings, useSettings, type PaperFilter } from '../lib/settings'
import { canInstall, promptInstall, subscribeInstall } from '../lib/pwa'
import {
  currentStreak,
  discardSession,
  latestOpenSession,
  progressMap,
  startDailySession,
  tally,
  tallyBy,
  visibleQuestions,
} from '../lib/study'

/** Shortest set the main button starts, so there is always something to do after the goal is met. */
const MIN_DAILY_SET = 10

function daysUntil(date: string): number | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return null
  return Math.round((new Date(date + 'T12:00').getTime() - new Date(todayKey() + 'T12:00').getTime()) / 864e5)
}

export default function StudyHome() {
  const settings = useSettings()
  const catalog = useCatalog()
  const pending = usePendingPacks()
  const [reports, setReports] = useState<ImportReport[]>([])
  const [busy, setBusy] = useState(false)
  const adding = useSyncExternalStore(subscribeDefaultPack, isAddingDefaultPack)
  const installable = useSyncExternalStore(subscribeInstall, canInstall)

  const data = useLiveQuery(async () => {
    const qs = await visibleQuestions()
    const progress = await progressMap()
    const bySection = tallyBy(qs, progress, (q) => q.section)
    return {
      packCount: await db.packs.count(),
      all: tally(qs, progress),
      sections: sortSections([...bySection.keys()]).map((code) => ({ code, ...bySection.get(code)! })),
      starred: qs.filter((q) => progress.get(q.id)?.starred).length,
      open: await latestOpenSession(),
      today: (await db.daily.get(todayKey())) ?? { answered: 0, correct: 0 },
      streak: await currentStreak(),
    }
  }, [settings.paper])

  if (!data) return <main className="screen" />

  const get = async (entries: CatalogEntry[]) => {
    setBusy(true)
    const out: ImportReport[] = []
    for (const e of entries) out.push(await downloadPack(e))
    // Only problems need attention; a pack that arrives is visible on the screen.
    setReports(out.filter((r) => r.status === 'failed' || r.skipped.length > 0))
    setBusy(false)
  }

  const days = daysUntil(settings.examDate)
  const countdown = days === null || days < 0 ? null : days === 0 ? 'Exam today. Good luck!' : `${plural(days, 'day')} to the exam`
  const paperLabel = settings.paper === 'both' ? 'Paper I & II' : `Paper ${settings.paper}`
  const left = settings.dailyGoal - data.today.answered
  const offered = pending.filter((e) => !isPostponed(e))
  const dailySize = Math.max(MIN_DAILY_SET, Math.min(settings.dailyGoal, left))

  return (
    <main className="screen">
      <TopBar
        title="CTET Prep"
        sub={countdown ?? `${paperLabel} · ${plural(data.all.total, 'question')}`}
        right={
          data.streak > 0 ? (
            <span className="streak" title="Days in a row">
              <IconFlame size={20} /> {plural(data.streak, 'day')}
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

      {reports.map((r, i) => (
        <ReportCard key={i} r={r} onClose={() => setReports((old) => old.filter((_, j) => j !== i))} />
      ))}

      {adding && data.packCount === 0 ? (
        <section className="card welcome" role="status">
          <h2>Welcome</h2>
          <p>Adding your practice test…</p>
        </section>
      ) : data.packCount === 0 ? (
        <section className="card welcome">
          <h2>Welcome</h2>
          <p>Which paper are you taking?</p>
          <Segmented<PaperFilter>
            label="Paper"
            value={settings.paper}
            onChange={(paper) => updateSettings({ paper })}
            options={[
              { value: 'I', label: 'Paper I', sub: 'Class 1–5' },
              { value: 'II', label: 'Paper II', sub: 'Class 6–8' },
              { value: 'both', label: 'Both' },
            ]}
          />
          <p>Now add some questions.</p>
          <div className="stack">
            {pending.length > 0 ? (
              <button className="btn primary" disabled={busy} onClick={() => get(pending)}>
                <IconDownload size={20} /> {busy ? 'Adding…' : `Get ${plural(pending.length, 'question pack')}`}
              </button>
            ) : (
              <p className="muted small">
                {catalog.status === 'error' ? catalog.error : catalog.status === 'ready' ? 'No packs are published yet.' : 'Looking for question packs…'}
              </p>
            )}
            <button className="btn" onClick={() => navigate('/packs')}>
              <IconUpload size={20} /> Add a pack file
            </button>
          </div>
          <button className="link-btn" onClick={() => navigate('/data')}>
            Coming from another phone? Restore your progress
          </button>
        </section>
      ) : (
        !adding &&
        offered.length > 0 && (
          <section className="card new-packs">
            <div>
              <b>{offered.length === 1 ? offered[0].title : `${offered.length} packs to download`}</b>
              <span className="muted small">
                {offered.every((e) => e.kind === 'update')
                  ? 'New version. Your progress is kept.'
                  : offered.length === 1
                    ? 'New question pack'
                    : 'New and updated question packs'}
              </span>
            </div>
            <div className="row">
              <button className="btn small-btn primary" disabled={busy} onClick={() => get(offered)}>
                <IconDownload size={18} /> {busy ? 'Adding…' : offered.length === 1 ? 'Get' : 'Get all'}
              </button>
              <button className="btn small-btn" onClick={() => postpone(pending)}>
                Later
              </button>
            </div>
          </section>
        )
      )}

      {data.packCount > 0 && data.all.total === 0 && (
        <section className="card empty">
          <h2>No questions for {paperLabel}</h2>
          <p className="muted">Your packs are for the other paper.</p>
          <button className="btn" onClick={() => updateSettings({ paper: 'both' })}>
            Show both papers
          </button>
        </section>
      )}

      {data.all.total > 0 && (
        <>
          <section className="card goal">
            <div className="row between">
              <h2>Today</h2>
              <span className="muted small">
                {data.today.answered ? `${pct(data.today.correct, data.today.answered)}% right` : ''}
              </span>
            </div>
            <ProgressBar value={data.today.answered / settings.dailyGoal} label="Daily goal" />
            <p className="muted small">
              {left > 0
                ? `${data.today.answered} of ${settings.dailyGoal} questions`
                : `Goal reached: ${plural(data.today.answered, 'question')} answered`}
            </p>
            {data.open ? (
              <div className="continue">
                <button className="btn primary big" onClick={() => navigate(`/session/${data.open!.id}`)}>
                  <span>Continue: {data.open.title}</span>
                  <small>
                    {Object.keys(data.open.answers).length} of {data.open.questionIds.length} answered
                    {data.open.subtitle ? ` · ${data.open.subtitle}` : ''}
                  </small>
                </button>
                <button
                  className="icon-btn"
                  aria-label="Discard this session"
                  title="Discard this session"
                  onClick={() => discardSession(data.open!.id)}
                >
                  <IconClose size={20} />
                </button>
              </div>
            ) : (
              <button
                className="btn primary big"
                onClick={async () => {
                  const id = await startDailySession(dailySize)
                  if (id) navigate(`/session/${id}`)
                }}
              >
                <span>
                  <IconPlay size={18} /> {left > 0 ? "Start today's practice" : 'Keep practising'}
                </span>
                <small>
                  {plural(Math.min(dailySize, data.all.total), 'question')}
                  {data.all.mistakes ? ', including past mistakes' : ' from all sections'}
                </small>
              </button>
            )}
          </section>

          <div className="quick-row">
            <button className="quick" onClick={() => navigate('/mistakes')}>
              <IconRedo size={22} />
              <b>Mistakes</b>
              <small>{data.all.mistakes ? `${data.all.mistakes} to fix` : 'None to fix'}</small>
            </button>
            <button className="quick" onClick={() => navigate('/test')}>
              <IconClock size={22} />
              <b>Mock test</b>
              <small>Timed</small>
            </button>
            <button className="quick" onClick={() => navigate('/mistakes?view=starred')}>
              <IconStar size={22} />
              <b>Starred</b>
              <small>{data.starred ? `${data.starred} saved` : 'None yet'}</small>
            </button>
          </div>

          <h2 className="section-title">Sections</h2>
          <div className="section-grid">
            {data.sections.map((s) => {
              const info = sectionInfo(s.code)
              return (
                <button key={s.code} className="section-card" onClick={() => navigate(`/section/${s.code}`)}>
                  <span className="sc-name">{info.name}</span>
                  <span className="sc-meta">
                    {s.seen} of {s.total} done
                  </span>
                  <ProgressBar value={s.total ? s.seen / s.total : 0} label={`${info.name} progress`} />
                  <span className="sc-foot">
                    <span className="sc-acc">{s.attempts ? `${pct(s.correct, s.attempts)}% right` : 'Not started'}</span>
                    {s.mistakes > 0 && <span className="sc-bad">{s.mistakes} to fix</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </main>
  )
}
