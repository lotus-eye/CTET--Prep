/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'

declare let self: ServiceWorkerGlobalScope

const SHARE_INBOX = 'share-inbox'

// Cache the app shell (HTML, JS, CSS, fonts, icons) so the app opens with no signal.
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// The page asks for this when the person taps "Reload" on the update bar.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

// Web Share Target: files shared from WhatsApp/Files arrive here as a POST.
// Park them in a cache, then open the Packs screen, which imports them.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData()
        const cache = await caches.open(SHARE_INBOX)
        let i = 0
        for (const entry of form.getAll('pack')) {
          if (typeof entry === 'string') continue
          const key = new Request(new URL(`__inbox/${Date.now()}-${i++}`, self.registration.scope).href)
          await cache.put(
            key,
            new Response(entry, {
              headers: { 'Content-Type': 'application/json', 'X-File-Name': encodeURIComponent(entry.name || 'shared.json') },
            }),
          )
        }
      } catch {
        /* fall through to the Packs screen, which will show nothing imported */
      }
      return Response.redirect(new URL('./#/packs?import=inbox', self.registration.scope).href, 303)
    })(),
  )
})
