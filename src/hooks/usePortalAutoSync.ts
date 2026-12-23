// path: src/hooks/usePortalAutoSync.ts
// While DM Forge is open on a campaign with the Player Portal module and a
// portal set up, it fetches the players' builds and notes about once a minute
// (and when the window comes back), so a build a player saves reaches their
// character page without anyone pressing Sync. Failures stay quiet: Sync on the
// Players tab shows them.
import { useEffect } from 'react'
import { pullPortal } from '../utils/portalSync'

const EVERY_MS = 60_000
const MIN_GAP_MS = 15_000 // focus/visibility can fire in bursts

export function usePortalAutoSync(campaignId: number | undefined, on: boolean) {
  useEffect(() => {
    if (campaignId == null || !on) return
    let gone = false, busy = false, last = 0

    const tick = async () => {
      if (gone || busy || document.visibilityState !== 'visible' || Date.now() - last < MIN_GAP_MS) return
      busy = true
      try {
        const cfg = await window.api.getPortalConfig(campaignId)
        if (gone || !cfg.url || !cfg.hasToken) return
        last = Date.now()
        await pullPortal(campaignId)
      } catch { /* unreachable portal: try again next time */ } finally {
        busy = false
      }
    }

    const timer = window.setInterval(tick, EVERY_MS)
    const onWake = () => { void tick() }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    void tick()
    return () => {
      gone = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [campaignId, on])
}
