import { useSyncExternalStore } from 'react'

/** Tiny hash router: works on GitHub Pages and inside the installed app without server rules. */
export interface Route {
  path: string[]
  query: URLSearchParams
}

function parse(): Route {
  const raw = location.hash.replace(/^#\/?/, '')
  const [p, q = ''] = raw.split('?')
  return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) }
}

let route = parse()
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => {
  route = parse()
  listeners.forEach((l) => l())
})

export function useRoute(): Route {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => route,
  )
}

export function navigate(to: string, replace = false) {
  const hash = '#' + (to.startsWith('/') ? to : '/' + to)
  if (replace) {
    history.replaceState(null, '', hash)
    route = parse()
    listeners.forEach((l) => l())
  } else {
    location.hash = hash
  }
}
