import { useSyncExternalStore } from 'react'

export type TextSize = 'S' | 'M' | 'L' | 'XL'
export type Theme = 'light' | 'dark' | 'system'
export type PaperFilter = 'I' | 'II' | 'both'

export interface Settings {
  size: TextSize
  theme: Theme
  paper: PaperFilter
  hindi: boolean
  vibrate: boolean
  catalogUrl: string
  lastBackupAt: number
  /** Questions to aim for each day. */
  dailyGoal: number
  /** Exam date as YYYY-MM-DD, or '' when not set. */
  examDate: string
  /** How the Mistakes screen groups questions. */
  groupBy: 'section' | 'pack'
}

const KEY = 'ctet-ui'

export const DEFAULT_SETTINGS: Settings = {
  size: 'M',
  theme: 'system',
  paper: 'both',
  hindi: false,
  vibrate: false,
  catalogUrl: './packs/catalog.json',
  lastBackupAt: 0,
  dailyGoal: 20,
  examDate: '',
  groupBy: 'section',
}

function read(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

let current: Settings = read()
const listeners = new Set<() => void>()

function apply(s: Settings) {
  const el = document.documentElement
  el.dataset.size = s.size
  el.dataset.theme = s.theme
  const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#16181B' : '#0F766E')
}

apply(current)
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => apply(current))

export function getSettings(): Settings {
  return current
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* storage unavailable: keep in memory */
  }
  apply(current)
  listeners.forEach((l) => l())
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
  )
}
