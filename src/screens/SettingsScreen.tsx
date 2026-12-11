import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../db/db'
import { Segmented, TopBar, plural } from '../components/ui'
import { reportsText } from '../lib/backup'
import { applyUpdate, checkForUpdate, isInstalled } from '../lib/pwa'
import { navigate } from '../lib/router'
import { DEFAULT_SETTINGS, updateSettings, useSettings, type PaperFilter, type TextSize, type Theme } from '../lib/settings'

type Goal = '10' | '20' | '30' | '50'

export default function SettingsScreen() {
  const s = useSettings()
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetDone, setResetDone] = useState(false)
  const [reportMsg, setReportMsg] = useState<string | null>(null)
  const [update, setUpdate] = useState<'checking' | Awaited<ReturnType<typeof checkForUpdate>> | null>(null)
  const reports = useLiveQuery(() => db.flags.count(), []) ?? 0

  const sendReports = async () => {
    const text = await reportsText()
    try {
      if (navigator.share) {
        await navigator.share({ title: 'CTET Prep question reports', text })
      } else {
        await navigator.clipboard.writeText(text)
        setReportMsg('Copied. Paste it into a message.')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setReportMsg('Could not share the reports on this device.')
    }
  }

  return (
    <main className="screen">
      <TopBar title="Settings" />

      <section className="card setting">
        <h2>Your exam</h2>
        <Segmented<PaperFilter>
          label="Paper"
          value={s.paper}
          onChange={(paper) => updateSettings({ paper })}
          options={[
            { value: 'I', label: 'Paper I' },
            { value: 'II', label: 'Paper II' },
            { value: 'both', label: 'Both' },
          ]}
        />
        <label className="toggle">
          <b>Exam date</b>
          <input
            className="text-input date"
            type="date"
            value={s.examDate}
            onChange={(e) => updateSettings({ examDate: e.target.value })}
          />
        </label>
        <h3>Questions a day</h3>
        <Segmented<Goal>
          label="Questions a day"
          value={String(s.dailyGoal) as Goal}
          onChange={(g) => updateSettings({ dailyGoal: Number(g) })}
          options={[
            { value: '10', label: '10' },
            { value: '20', label: '20' },
            { value: '30', label: '30' },
            { value: '50', label: '50' },
          ]}
        />
      </section>

      <section className="card setting">
        <h2>Reading</h2>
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
        <label className="toggle">
          <span>
            <b>Show Hindi first</b>
            <small className="muted">When a question has a Hindi version</small>
          </span>
          <input type="checkbox" checked={s.hindi} onChange={(e) => updateSettings({ hindi: e.target.checked })} />
        </label>
        <label className="toggle">
          <b>Vibrate on a wrong answer</b>
          <input type="checkbox" checked={s.vibrate} onChange={(e) => updateSettings({ vibrate: e.target.checked })} />
        </label>
      </section>

      <div className="list">
        <button className="list-row" onClick={() => navigate('/data')}>
          <span className="row-text">
            Backup and new phone
            <small className="muted">
              {s.lastBackupAt ? `Last saved ${new Date(s.lastBackupAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : 'Not saved yet'}
            </small>
          </span>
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
            {update === 'ready' ? 'Install the new version' : 'Check for an update'}
            <small className="muted" role="status">
              {update === 'checking'
                ? 'Checking…'
                : update === 'current'
                  ? 'You have the latest version'
                  : update === 'ready'
                    ? 'A new version is ready. Tap to reload.'
                    : update === 'offline'
                      ? 'Could not check. Connect to the internet and try again.'
                      : update === 'unsupported'
                        ? 'Reload the page to get the latest version'
                        : `Version ${__APP_VERSION__}, built ${__BUILD_DATE__}`}
            </small>
          </span>
        </button>
        {reports > 0 && (
          <button className="list-row" onClick={sendReports}>
            <span className="row-text">
              Send question reports
              <small className="muted">{reportMsg ?? `${plural(reports, 'question')} reported`}</small>
            </span>
          </button>
        )}
      </div>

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

      <details className="card advanced">
        <summary>Advanced</summary>
        <label className="field">
          <span>Pack list address</span>
          <input
            className="text-input"
            defaultValue={s.catalogUrl}
            onBlur={(e) => updateSettings({ catalogUrl: e.target.value.trim() || DEFAULT_SETTINGS.catalogUrl })}
            inputMode="url"
            autoCapitalize="off"
            spellCheck={false}
          />
        </label>
        <p className="muted small">Reset clears answers, mistakes, stars and streaks. Packs stay installed.</p>
        <button
          className={'btn block' + (confirmReset ? ' danger' : '')}
          onClick={async () => {
            if (!confirmReset) return setConfirmReset(true)
            await db.transaction('rw', [db.progress, db.sessions, db.daily, db.flags], async () => {
              await Promise.all([db.progress.clear(), db.sessions.clear(), db.daily.clear(), db.flags.clear()])
            })
            setConfirmReset(false)
            setResetDone(true)
          }}
        >
          {confirmReset ? 'Tap again to clear all progress' : 'Reset progress'}
        </button>
        {resetDone && <p className="report neutral">Progress cleared.</p>}
      </details>

      <p className="muted small center">Works offline. Your data stays on this device.</p>
    </main>
  )
}
