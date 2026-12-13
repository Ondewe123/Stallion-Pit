// Stallion Pit offline shell. Keeps the app itself (page + built code) on the
// device so it opens with no signal. Live data still comes from Supabase and is
// never cached here; the Wiring page keeps its own copy (stallion-wiring-v1).
const SHELL = 'stallion-shell-v1'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => k.startsWith('stallion-shell-') && k !== SHELL).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Pages: network first, fall back to the last copy of the app page.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL)
      try {
        const res = await fetch(req)
        if (res.ok) cache.put('/index.html', res.clone())
        return res
      } catch {
        return (await cache.match('/index.html')) || Response.error()
      }
    })())
    return
  }

  // Built files have content hashes in their names, so a cached copy never goes stale.
  if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg' || url.pathname === '/icons.svg') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL)
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok) cache.put(req, res.clone())
      return res
    })())
  }
})
