import { useEffect, useRef, type ReactNode } from 'react'
import { navigate } from '../lib/router'
import type { ImportReport } from '../lib/importPack'
import { IconBook, IconBox, IconChart, IconClose, IconGear, IconLeft, IconRedo } from './icons'

export function TopBar({ title, sub, back, right }: { title: string; sub?: string; back?: string; right?: ReactNode }) {
  return (
    <header className="topbar">
      {back && (
        <button className="icon-btn" aria-label="Back" onClick={() => navigate(back)}>
          <IconLeft />
        </button>
      )}
      <div className="topbar-text">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {right}
    </header>
  )
}

const TABS = [
  { key: 'study', label: 'Study', Icon: IconBook, to: '/' },
  { key: 'mistakes', label: 'Mistakes', Icon: IconRedo, to: '/mistakes' },
  { key: 'packs', label: 'Packs', Icon: IconBox, to: '/packs' },
  { key: 'progress', label: 'Progress', Icon: IconChart, to: '/progress' },
  { key: 'settings', label: 'Settings', Icon: IconGear, to: '/settings' },
]

export function TabBar({ active, mistakes, packs }: { active: string; mistakes?: number; packs?: number }) {
  const badges: Record<string, number | undefined> = { mistakes, packs }
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ key, label, Icon, to }) => (
        <button
          key={key}
          className={'tab' + (active === key ? ' active' : '')}
          aria-current={active === key ? 'page' : undefined}
          onClick={() => navigate(to)}
        >
          <span className="tab-icon">
            <Icon size={24} />
            {!!badges[key] && <span className={'badge ' + key}>{badges[key]! > 99 ? '99+' : badges[key]}</span>}
          </span>
          <span className="tab-label">{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string; sub?: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.sub !== undefined && <small>{o.sub}</small>}
        </button>
      ))}
    </div>
  )
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)))
  return (
    <div className="pbar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div style={{ width: pct + '%' }} />
    </div>
  )
}

const REPORT_TITLES: Record<ImportReport['status'], string> = {
  imported: 'Pack added',
  updated: 'Pack updated',
  ignored: 'Already installed',
  failed: 'Could not add this file',
  restored: 'Progress restored',
}

export function ReportCard({ r, onClose }: { r: ImportReport; onClose?: () => void }) {
  const tone = r.status === 'failed' ? 'bad' : r.status === 'ignored' ? 'neutral' : 'good'
  return (
    <div className={`report ${tone}`} role="status">
      <div className="report-head">
        <strong>{REPORT_TITLES[r.status]}</strong>
        {onClose && (
          <button className="link-btn" onClick={onClose}>
            Dismiss
          </button>
        )}
      </div>
      {r.fileName && <p className="muted small">{r.fileName}</p>}
      <p>{r.message}</p>
      {r.status === 'updated' && (
        <p className="small">
          {r.added} added · {r.updated} updated · {r.removed} removed
        </p>
      )}
      {r.skipped.length > 0 && (
        <details className="skipped">
          <summary>
            {r.skipped.length} question{r.skipped.length > 1 ? 's' : ''} skipped
          </summary>
          <ul>
            {r.skipped.map((s) => (
              <li key={s.index + (s.id ?? '')}>
                <b>Question {s.index + 1}</b>
                {s.id ? ` (${s.id})` : ''}: {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** Bottom sheet. Tapping outside, Escape or Close dismisses it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function pct(n: number, d: number) {
  return d ? Math.round((n / d) * 100) : 0
}
