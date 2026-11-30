// Installable app + offline copy, portal only. The static export stays a plain
// web page: it has no server to sign out of, and its bundles are files anyway.
let deferredPrompt: any = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(f => f())

export function setupPwa() {
  // Added from code rather than index.html so the static site doesn't request
  // a manifest it doesn't have.
  if (!document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = 'manifest.webmanifest'
    document.head.appendChild(link)
  }
  if (!document.querySelector('meta[name="theme-color"]')) {
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = '#15120e'
    document.head.appendChild(meta)
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()
    deferredPrompt = e
    notify()
  })
  window.addEventListener('appinstalled', () => { deferredPrompt = null; notify() })
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* still works online */ })
  }
}

export const canInstall = () => deferredPrompt !== null

export async function install() {
  if (!deferredPrompt) return
  deferredPrompt.prompt()
  try { await deferredPrompt.userChoice } catch { /* dismissed */ }
  deferredPrompt = null
  notify()
}

export function onInstallChange(f: () => void): () => void {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

// On sign-out the offline copy goes too, so the next person on this device
// doesn't open the app to someone else's pages.
export async function clearOfflineCopy() {
  if (!('caches' in window)) return
  const keys = await caches.keys()
  await Promise.all(keys.filter(k => k.startsWith('portal-')).map(k => caches.delete(k)))
}
