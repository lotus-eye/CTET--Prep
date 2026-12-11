import { useRef, useState } from 'react'
import { IconDownload, IconShare, IconUpload } from '../components/icons'
import { TopBar } from '../components/ui'
import { canShareFiles, downloadBackup, restoreBackup, shareBackup } from '../lib/backup'
import { useSettings } from '../lib/settings'

/** Back up progress, or carry it to another phone. */
export default function DataScreen() {
  const settings = useSettings()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const canShare = canShareFiles()

  const run = async (job: () => Promise<string | null>) => {
    setBusy(true)
    setMsg(null)
    try {
      const text = await job()
      if (text) setMsg({ ok: true, text })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const download = () =>
    run(async () => {
      await downloadBackup()
      return 'Progress file saved to your downloads.'
    })

  return (
    <main className="screen">
      <TopBar title="Backup and new phone" back="/settings" />

      {msg && (
        <p className={`report ${msg.ok ? 'good' : 'bad'}`} role="status">
          {msg.text}
        </p>
      )}

      <section className="card">
        <h2>Save your progress</h2>
        <p className="muted small">
          One file with your answers, mistakes, stars and question packs.{' '}
          {settings.lastBackupAt > 0
            ? `Last saved ${new Date(settings.lastBackupAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}.`
            : 'Not saved yet.'}
        </p>
        <div className="stack">
          {canShare && (
            <button
              className="btn primary block"
              disabled={busy}
              onClick={() => run(async () => ((await shareBackup()) ? 'Progress file shared.' : null))}
            >
              <IconShare size={20} /> Send to WhatsApp, Drive or email
            </button>
          )}
          <button className={'btn block' + (canShare ? '' : ' primary')} disabled={busy} onClick={download}>
            <IconDownload size={20} /> Save to this device
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Bring progress here</h2>
        <p className="muted small">
          Choose a progress file. It is added to what is already on this phone, so nothing is lost.
        </p>
        <button className="btn block" disabled={busy} onClick={() => input.current?.click()}>
          <IconUpload size={20} /> Choose a progress file
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,.txt,application/json,text/plain"
          hidden
          data-testid="restore-input"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void run(async () => restoreBackup(await f.text()))
          }}
        />
      </section>

      <section className="card">
        <h2>Moving to a new phone</h2>
        <ol className="steps">
          <li>On the old phone, save your progress and send the file to yourself.</li>
          <li>On the new phone, open the app's link and install it.</li>
          <li>Come to this screen there and choose the file.</li>
        </ol>
        <p className="muted small">App updates keep your progress. Uninstalling the app or clearing its data deletes it, so save a file first.</p>
      </section>
    </main>
  )
}
