import { registerSW } from 'virtual:pwa-register'

let ready = false
let update: ((reload?: boolean) => Promise<void>) | null = null
const listeners = new Set<() => void>()

export function initPwa() {
  if (!('serviceWorker' in navigator)) return
  try {
    update = registerSW({
      onNeedRefresh() {
        ready = true
        listeners.forEach((l) => l())
      },
      onRegisteredSW(_url, reg) {
        // Look for a new version every hour while the app stays open.
        if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
      },
    })
  } catch {
    /* service workers blocked (e.g. inside a sandboxed preview) */
  }
}

export function subscribeUpdate(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function updateReady() {
  return ready
}

export function applyUpdate() {
  void update?.(true)
}

/* ---------- "Install app" button (Chrome on Android fires beforeinstallprompt) ---------- */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let installEvent: InstallPromptEvent | null = null
const installListeners = new Set<() => void>()
const notifyInstall = () => installListeners.forEach((l) => l())

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as InstallPromptEvent
  notifyInstall()
})
window.addEventListener('appinstalled', () => {
  installEvent = null
  notifyInstall()
})

export function subscribeInstall(cb: () => void) {
  installListeners.add(cb)
  return () => {
    installListeners.delete(cb)
  }
}

export function canInstall() {
  return !!installEvent && !matchMedia('(display-mode: standalone)').matches
}

export async function promptInstall() {
  if (!installEvent) return
  await installEvent.prompt()
  await installEvent.userChoice.catch(() => null)
  installEvent = null
  notifyInstall()
}
