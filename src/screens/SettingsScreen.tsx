import { useRef, useState } from 'react'
import { ReportCard, Segmented, TopBar } from '../components/ui'
import { removedPapers, restoreRemovedPapers } from '../lib/catalog'
import { importPackFile, type ImportReport } from '../lib/importPack'
import { applyUpdate, checkForUpdate, isInstalled } from '../lib/pwa'
import { navigate } from '../lib/router'
import { updateSettings, useSettings, type TextSize, type Theme } from '../lib/settings'

const UPDATE_TEXT = {
  checking: 'Checking…',
  current: 'You have the latest version',
  ready: 'A new version is ready. Tap to install it.',
  offline: 'Could not check. Connect to the internet and try again.',
  unsupported: 'Reload the page to get the latest version',
}

export default function SettingsScreen() {
  const s = useSettings()
  const [reports, setReports] = useState<ImportReport[]>([])
  const [removed, setRemoved] = useState(removedPapers().length)
  const [update, setUpdate] = useState<keyof typeof UPDATE_TEXT | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const onFiles = async (files: FileList | null) => {
    const out: ImportReport[] = []
    for (const f of Array.from(files ?? [])) out.push(await importPackFile(f))
    setReports((old) => [...out, ...old])
    if (fileInput.current) fileInput.current.value = ''
  }

  return (
    <main className="screen">
      <TopBar title="Settings" />

      {reports.map((r, i) => (
        <ReportCard key={i} r={r} onClose={() => setReports((old) => old.filter((_, j) => j !== i))} />
      ))}

      <section className="card setting">
        <h3>Text size</h3>
        <Segmented<TextSize>
          label="Text size"
          value={s.size}
          onChange={(size) => updateSettings({ size })}
          options={[
            { value: 'S', label: 'S' },
            { value: 'M', label: 'M' },
            { value: 'L', label: 'L' },
            { value: 'XL', label: 'XL' },
          ]}
        />
        <h3>Theme</h3>
        <Segmented<Theme>
          label="Theme"
          value={s.theme}
          onChange={(theme) => updateSettings({ theme })}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'Same as phone' },
          ]}
        />
      </section>

      <div className="list">
        <button className="list-row" onClick={() => fileInput.current?.click()}>
          <span className="row-text">
            Add a paper from a file
            <small className="muted">Published papers appear by themselves</small>
          </span>
        </button>
        {removed > 0 && (
          <button
            className="list-row"
            onClick={() => {
              setRemoved(0)
              void restoreRemovedPapers()
            }}
          >
            <span className="row-text">Bring back removed papers</span>
          </button>
        )}
        <button className="list-row" onClick={() => navigate('/data')}>
          <span className="row-text">Backup and new phone</span>
          <span className="chev right" aria-hidden="true" />
        </button>
        <button
          className="list-row"
          disabled={update === 'checking'}
          onClick={async () => {
            if (update === 'ready') return applyUpdate()
            setUpdate('checking')
            setUpdate(await checkForUpdate())
          }}
        >
          <span className="row-text">
            Check for an update
            <small className="muted" role="status">
              {update ? UPDATE_TEXT[update] : `Built ${__BUILD_DATE__}`}
            </small>
          </span>
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        multiple
        hidden
        onChange={(e) => onFiles(e.target.files)}
        data-testid="file-input"
      />

      {!isInstalled() && (
        <section className="card">
          <h2>Install on your phone</h2>
          <p className="small">
            <b>Android:</b> in Chrome, open the menu (⋮) and choose Add to Home screen.
          </p>
          <p className="small">
            <b>iPhone:</b> in Safari, tap Share and choose Add to Home Screen.
          </p>
        </section>
      )}
    </main>
  )
}
