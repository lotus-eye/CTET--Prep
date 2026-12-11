import { dropOldLanguageQuestions } from '../db/db'
import { importPackText } from './importPack'

const URL_PATH = './packs/practice-test.json'
/** Set once the built-in pack has been added, so removing it later is respected. */
const DONE_KEY = 'ctet-default-pack'

let adding = false
const listeners = new Set<() => void>()

export const isAddingDefaultPack = () => adding
export function subscribeDefaultPack(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function setAdding(v: boolean) {
  adding = v
  listeners.forEach((l) => l())
}

function alreadyDone(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1'
  } catch {
    return false
  }
}

/** Add the practice test that comes with the app. If it fails (no internet), it is tried again on the next start. */
export async function addDefaultPack(): Promise<void> {
  const needed = !alreadyDone()
  if (needed) setAdding(true)
  try {
    await dropOldLanguageQuestions()
    if (!needed) return
    const res = await fetch(new URL(URL_PATH, location.href), { cache: 'no-store', signal: AbortSignal.timeout?.(15000) })
    if (!res.ok) return
    const report = await importPackText(await res.text())
    if (report.status !== 'failed') localStorage.setItem(DONE_KEY, '1')
  } catch {
    /* offline or storage unavailable */
  } finally {
    if (needed) setAdding(false)
  }
}