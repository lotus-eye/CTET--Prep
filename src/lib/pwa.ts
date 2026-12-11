import { registerSW } from 'virtual:pwa-register'

let registration: ServiceWorkerRegistration | undefined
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
        if (!reg) return
        registration = reg
        // Look for a new version every hour, and whenever the app is brought back to the front
        // (an installed app can stay in memory for days without a fresh page load).
        const look = () => void reg.update().catch(() => {})
        setInterval(look, 60 * 60 * 1000)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') look()
        })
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

/** Ask now whether a newer version of the app has been published. */
export async function checkForUpdate(): Promise<'ready' | 'current' | 'offline' | 'unsupported'> {
  if (ready) return 'ready'
  if (!navigator.onLine) return 'offline'
  if (!registration) return 'unsupported'
  try {
    await registration.update()
  } catch {
    return 'offline'
  }
  return registration.installing || registration.waiting ? 'ready' : 'current'
}

export function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches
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
