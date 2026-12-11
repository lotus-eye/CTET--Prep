import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { IconClose } from '../components/icons'
import { ProgressBar, ReportCard, TopBar, pct } from '../components/ui'
import { syncPapers, usePaperSync } from '../lib/catalog'
import { drainShareInbox, type ImportReport } from '../lib/importPack'
import { canInstall, promptInstall, subscribeInstall } from '../lib/pwa'
import { navigate, useRoute } from '../lib/router'
import { discardSession, latestOpenSession, progressMap, tallyBy } from '../lib/study'

export default function HomeScreen() {
  const route = useRoute()
  const sync = usePaperSync()
  const installable = useSyncExternalStore(subscribeInstall, canInstall)
  const [reports, setReports] = useState<ImportReport[]>([])

  // Files shared from other apps arrive via the service worker; import them as soon as we land here.
  useEffect(() => {
    if (route.query.get('import') !== 'inbox') return
    drainShareInbox().then((r) => {
      if (r.length) setReports((old) => [...r, ...old])
      navigate('/', true)
    })
  }, [route.query])

  const data = useLiveQuery(async () => {
    const totals = tallyBy(await db.questions.toArray(), await progressMap(), (q) => q.packId)
    return {
      open: await latestOpenSession(),
      papers: (await db.packs.toArray())
        .map((p) => ({ ...p, t: totals.get(p.packId) }))
        .sort((a, b) => a.importedAt - b.importedAt),
    }
  }, [])

  if (!data) return <main className="screen" />
  const { open, papers } = data

  return (
    <main className="screen">
      <TopBar title="CTET Prep" />

      {installable && (
        <section className="card install">
          <img src="./icons/icon-192.png" alt="" />
          <div>
            <b>Install CTET Prep</b>
            <span className="muted small">Works offline</span>
          </div>
          <button className="btn small-btn primary" onClick={promptInstall}>
            Install
          </button>
        </section>
      )}

      {reports.map((r, i) => (
        <ReportCard key={i} r={r} onClose={() => setReports((old) => old.filter((_, j) => j !== i))} />
      ))}

      {open && (
        <div className="continue">
          <button className="btn primary big" onClick={() => navigate(`/session/${open.id}`)}>
            <span>Continue</span>
            <small>
              {open.title} · {Object.keys(open.answers).length} of {open.questionIds.length} answered
            </small>
          </button>
          <button className="icon-btn" aria-label="Discard this session" onClick={() => discardSession(open.id)}>
            <IconClose size={20} />
          </button>
        </div>
      )}

      {papers.length === 0 ? (
        <section className="card" role="status">
          {sync === 'busy' ? (
            <p className="muted">Getting your papers…</p>
          ) : (
            <>
              <p>No papers yet. Connect to the internet and try again.</p>
              <button className="btn primary" onClick={() => syncPapers()}>
                Try again
              </button>
            </>
          )}
        </section>
      ) : (
        <ul className="pack-list">
          {papers.map((p) => (
            <li key={p.packId}>
              <button className="card pack" onClick={() => navigate(`/pack/${p.packId}`)}>
                <b>{p.title}</b>
                <ProgressBar value={p.t ? p.t.seen / p.t.total : 0} label={`${p.title} done`} />
                <span className="row between small muted">
                  <span>
                    {p.t?.seen ?? 0} of {p.questionCount} done
                  </span>
                  {!!p.t?.attempts && <span>{pct(p.t.correct, p.t.attempts)}% right</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
