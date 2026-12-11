import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { db } from '../db/db'
import { IconDownload, IconRefresh, IconUpload } from '../components/icons'
import { ProgressBar, ReportCard, TopBar, pct, plural } from '../components/ui'
import { checkCatalog, downloadPack, useCatalog, usePendingPacks, type CatalogEntry } from '../lib/catalog'
import { drainShareInbox, importPackFile, type ImportReport } from '../lib/importPack'
import { navigate, useRoute } from '../lib/router'
import { progressMap, tallyBy } from '../lib/study'

export default function PacksScreen() {
  const route = useRoute()
  const catalog = useCatalog()
  const pending = usePendingPacks()
  const [reports, setReports] = useState<ImportReport[]>([])
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const data = useLiveQuery(async () => {
    const totals = tallyBy(await db.questions.toArray(), await progressMap(), (q) => q.packId)
    return (await db.packs.toArray())
      .map((p) => ({ ...p, t: totals.get(p.packId) }))
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [])

  // Files shared from other apps arrive via the service worker; import them as soon as we land here.
  useEffect(() => {
    if (route.query.get('import') !== 'inbox') return
    drainShareInbox().then((r) => {
      if (r.length) setReports((old) => [...r, ...old])
      navigate('/packs', true)
    })
  }, [route.query])

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const out: ImportReport[] = []
    for (const f of Array.from(files)) out.push(await importPackFile(f))
    setReports((old) => [...out, ...old])
    setBusy(false)
    if (fileInput.current) fileInput.current.value = ''
  }

  const get = async (entries: CatalogEntry[]) => {
    setBusy(true)
    for (const e of entries) {
      const r = await downloadPack(e)
      setReports((old) => [r, ...old])
    }
    setBusy(false)
  }

  return (
    <main className="screen">
      <TopBar
        title="Packs"
        sub={data ? `${plural(data.length, 'pack')} installed` : undefined}
        right={
          <button
            className="icon-btn"
            aria-label="Check for new packs"
            disabled={catalog.status === 'loading'}
            onClick={() => checkCatalog()}
          >
            <IconRefresh />
          </button>
        }
      />

      {reports.map((r, i) => (
        <ReportCard key={i} r={r} onClose={() => setReports((old) => old.filter((_, j) => j !== i))} />
      ))}

      <section className="card">
        <div className="row between">
          <h2>Available to download</h2>
          {pending.length > 1 && (
            <button className="btn small-btn primary" disabled={busy} onClick={() => get(pending)}>
              Get all {pending.length}
            </button>
          )}
        </div>
        {catalog.status === 'error' && <p className="muted">{catalog.error}</p>}
        {catalog.status === 'loading' && <p className="muted">Checking…</p>}
        {catalog.status === 'ready' && pending.length === 0 && <p className="muted">You have every pack.</p>}
        {pending.length > 0 && (
          <ul className="catalog">
            {pending.map((c) => (
              <li key={c.packId}>
                <div>
                  <b>{c.title}</b>
                  <p className="muted small">
                    {[
                      c.kind === 'update' ? 'New version' : null,
                      c.questionCount ? plural(c.questionCount, 'question') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <button className="btn small-btn" disabled={busy} onClick={() => get([c])} aria-label={`Get ${c.title}`}>
                  <IconDownload size={18} /> {c.kind === 'new' ? 'Get' : 'Update'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <h2 className="section-title">Your packs</h2>
      {data?.length === 0 && <p className="card muted">No packs yet. Get one above, or add a pack file below.</p>}
      <ul className="pack-list">
        {(data ?? []).map((p) => (
          <li key={p.packId}>
            <button className="card pack" onClick={() => navigate(`/pack/${p.packId}`)}>
              <span className="pack-head">
                <b>{p.title}</b>
                <span className="pill">{p.paper === 'both' ? 'Paper I & II' : `Paper ${p.paper}`}</span>
              </span>
              <ProgressBar value={p.t ? p.t.seen / p.t.total : 0} label={`${p.title} done`} />
              <span className="row between small muted">
                <span>
                  {p.t?.seen ?? 0} of {p.questionCount} done
                  {p.t?.attempts ? ` · ${pct(p.t.correct, p.t.attempts)}% right` : ''}
                </span>
                {!!p.t?.mistakes && <span className="count">{plural(p.t.mistakes, 'mistake')}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <button className="btn block" disabled={busy} onClick={() => fileInput.current?.click()}>
        <IconUpload size={20} /> Add a pack file
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        multiple
        hidden
        onChange={(e) => onFiles(e.target.files)}
        data-testid="file-input"
      />
      <p className="muted small">On Android you can also share a pack file to CTET Prep from WhatsApp or Files.</p>
    </main>
  )
}
