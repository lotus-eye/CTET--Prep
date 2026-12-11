import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { db } from '../db/db'
import { IconDownload, IconPlay, IconTrash, IconUpload } from '../components/icons'
import { ReportCard, TopBar } from '../components/ui'
import {
  downloadCatalogPack,
  drainShareInbox,
  fetchCatalog,
  importPackFile,
  type CatalogEntry,
  type ImportReport,
} from '../lib/importPack'
import { navigate, useRoute } from '../lib/router'
import { useSettings } from '../lib/settings'
import { startPackSession } from '../lib/study'

export default function PacksScreen() {
  const settings = useSettings()
  const route = useRoute()
  const packs = useLiveQuery(() => db.packs.orderBy('packId').toArray(), [])
  const [reports, setReports] = useState<ImportReport[]>([])
  const [catalog, setCatalog] = useState<{ base: string; packs: CatalogEntry[] } | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // Files shared from WhatsApp arrive via the service worker; import them as soon as we land here.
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

  const checkCatalog = async () => {
    setBusy(true)
    setCatalogError(null)
    try {
      setCatalog(await fetchCatalog(settings.catalogUrl))
    } catch (e) {
      setCatalogError(
        navigator.onLine ? (e as Error).message : 'You are offline. Connect to the internet to get new packs.',
      )
    } finally {
      setBusy(false)
    }
  }

  const installed = new Map((packs ?? []).map((p) => [p.packId, p]))

  return (
    <main className="screen">
      <TopBar title="Packs" sub={packs ? `${packs.length} installed` : undefined} />

      <div className="stack">
        <button className="btn primary block" disabled={busy} onClick={() => fileInput.current?.click()}>
          <IconUpload size={20} /> Import pack file
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json,text/plain"
          multiple
          hidden
          onChange={(e) => onFiles(e.target.files)}
          data-testid="file-input"
        />
        <button className="btn block" disabled={busy} onClick={checkCatalog}>
          <IconDownload size={20} /> Get new packs
        </button>
      </div>

      <p className="muted small hint">
        Tip: in WhatsApp, long-press a pack file, tap Share, and choose CTET Prep.
      </p>

      {reports.map((r, i) => (
        <ReportCard key={i} r={r} onClose={() => setReports((old) => old.filter((_, j) => j !== i))} />
      ))}

      {catalogError && <p className="report bad">{catalogError}</p>}

      {catalog && (
        <section className="card">
          <h2>Available packs</h2>
          {catalog.packs.length === 0 && <p className="muted">No packs listed yet.</p>}
          <ul className="catalog">
            {catalog.packs.map((c) => {
              const have = installed.get(c.packId)
              const state = !have ? 'new' : have.version < c.version ? 'update' : 'have'
              return (
                <li key={c.packId}>
                  <div>
                    <b>{c.title}</b>
                    <p className="muted small">
                      v{c.version}
                      {c.questionCount ? ` · ${c.questionCount} questions` : ''}
                      {c.updatedAt ? ` · ${c.updatedAt}` : ''}
                    </p>
                  </div>
                  {state === 'have' ? (
                    <span className="pill">Installed</span>
                  ) : (
                    <button
                      className="btn small-btn primary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true)
                        const r = await downloadCatalogPack(c, catalog.base)
                        setReports((old) => [r, ...old])
                        setBusy(false)
                      }}
                    >
                      {state === 'new' ? 'Download' : 'Update'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <h2 className="section-title">Installed</h2>
      {packs && packs.length === 0 && <p className="card muted">No packs yet. Import one above.</p>}
      <ul className="pack-list">
        {(packs ?? []).map((p) => (
          <li key={p.packId} className="card pack">
            <div className="pack-head">
              <b>{p.title}</b>
              <span className="pill">{p.paper === 'both' ? 'Paper I & II' : `Paper ${p.paper}`}</span>
            </div>
            <p className="muted small">
              {p.questionCount} questions · version {p.version} · {p.source === 'pyq' ? 'past paper' : 'practice'}
            </p>
            {p.description && <p className="small">{p.description}</p>}
            {confirmDelete === p.packId ? (
              <div className="row confirm">
                <span className="small">Delete this pack? Your progress on it is kept.</span>
                <button
                  className="btn small-btn danger"
                  onClick={async () => {
                    await db.transaction('rw', db.packs, db.questions, async () => {
                      await db.questions.where('packId').equals(p.packId).delete()
                      await db.packs.delete(p.packId)
                    })
                    setConfirmDelete(null)
                  }}
                >
                  Delete
                </button>
                <button className="btn small-btn" onClick={() => setConfirmDelete(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="row">
                <button
                  className="btn small-btn"
                  onClick={async () => {
                    const id = await startPackSession(p.packId)
                    if (id) navigate(`/session/${id}`)
                  }}
                >
                  <IconPlay size={18} /> Practise in order
                </button>
                <button className="icon-btn" aria-label={`Delete ${p.title}`} onClick={() => setConfirmDelete(p.packId)}>
                  <IconTrash size={20} />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </main>
  )
}
