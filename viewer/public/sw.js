// Service worker for the player portal: keeps the last copy of the app and the
// player's pages so they open offline. Registered only in portal mode
// (viewer/src/pwa.ts).
//
//   app files (assets/)      cache first: vite content-hashes their names
//   images and icons         cached copy at once, refreshed in the background
//   everything else          network first, cached copy when offline
//                            (index.html, site.json, api/me, api/me/bundle)
//
// Only successful responses are stored, so a 401 after sign-out never replaces
// the page with an error, and sign-out deletes the cache entirely.
const CACHE = 'portal-v1'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('portal-') && key !== CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  const p = url.pathname
  if (p.endsWith('/sw.js')) return
  if (p.includes('/assets/')) event.respondWith(cacheFirst(req))
  else if (p.includes('/images/') || p.includes('/icons/')) event.respondWith(staleWhileRevalidate(req, event))
  else event.respondWith(networkFirst(req))
})

async function cacheFirst(req) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(req)
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok) cache.put(req, res.clone())
  return res
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(req)
  const refresh = fetch(req).then(res => {
    if (res.ok) cache.put(req, res.clone())
    return res
  })
  if (hit) {
    event.waitUntil(refresh.catch(() => {}))
    return hit
  }
  return refresh
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE)
  try {
    const res = await fetch(req)
    if (res.ok) cache.put(req, res.clone())
    return res
  } catch (err) {
    const hit = await cache.match(req)
    if (hit) return hit
    throw err
  }
}
