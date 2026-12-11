import { useState } from 'react'
import { db } from '../db/db'
import { Segmented, TopBar } from '../components/ui'
import { updateSettings, useSettings, type PaperFilter, type TextSize, type Theme } from '../lib/settings'

export default function SettingsScreen() {
  const s = useSettings()
  const [confirmReset, setConfirmReset] = useState(0)
  const [done, setDone] = useState<string | null>(null)

  return (
    <main className="screen">
      <TopBar title="Settings" />

      <section className="card setting">
        <h2>Text size</h2>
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
        <p className="preview">Which part of a plant cell carries out photosynthesis?</p>
      </section>

      <section className="card setting">
        <h2>Theme</h2>
        <Segmented<Theme>
          label="Theme"
          value={s.theme}
          onChange={(theme) => updateSettings({ theme })}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'Phone' },
          ]}
        />
      </section>

      <section className="card setting">
        <h2>Which paper are you taking?</h2>
        <p className="muted small">Hides packs made only for the other paper.</p>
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
      </section>

      <section className="card setting">
        <label className="toggle">
          <span>
            <b>Show Hindi first</b>
            <small className="muted">When a question has a Hindi version</small>
          </span>
          <input type="checkbox" checked={s.hindi} onChange={(e) => updateSettings({ hindi: e.target.checked })} />
        </label>
        <label className="toggle">
          <span>
            <b>Vibrate on a wrong answer</b>
          </span>
          <input type="checkbox" checked={s.vibrate} onChange={(e) => updateSettings({ vibrate: e.target.checked })} />
        </label>
      </section>

      <section className="card setting">
        <h2>Pack list address</h2>
        <p className="muted small">Where "Get new packs" looks. Leave as is unless you were given a new link.</p>
        <input
          className="text-input"
          value={s.catalogUrl}
          onChange={(e) => updateSettings({ catalogUrl: e.target.value.trim() || './packs/catalog.json' })}
          inputMode="url"
          autoCapitalize="off"
          spellCheck={false}
        />
      </section>

      <section className="card setting">
        <h2>Reset</h2>
        <p className="muted small">Clears answers, mistakes, stars and streaks. Packs stay installed.</p>
        <button
          className={'btn block' + (confirmReset ? ' danger' : '')}
          onClick={async () => {
            if (!confirmReset) return setConfirmReset(1)
            await db.transaction('rw', [db.progress, db.sessions, db.daily, db.flags], async () => {
              await Promise.all([db.progress.clear(), db.sessions.clear(), db.daily.clear(), db.flags.clear()])
            })
            setConfirmReset(0)
            setDone('Progress cleared.')
          }}
        >
          {confirmReset ? 'Tap again to clear all progress' : 'Reset progress'}
        </button>
        {done && <p className="report neutral">{done}</p>}
      </section>

      <p className="muted small center">CTET Prep · works offline · your data stays on this phone</p>
    </main>
  )
}
