// path: src/components/rules/useRules.ts
// The campaign's rules as DM Forge sees them: the SRD ruleset (loaded lazily —
// it's ~700 KB and only these screens need it) plus the DM's packs from
// userData/rule-packs, through the same engine the player app runs.
import { useEffect, useState } from 'react'
import { loadRules, type Rules } from '../../../shared/rules/engine'
import type { RulePacksInfo } from '../../types'

export function useRules(campaignId: number | undefined, refreshKey = 0) {
  const [rules, setRules] = useState<Rules | null>(null)
  const [info, setInfo] = useState<RulePacksInfo | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([import('../../../rulesets/dnd2014'), window.api.getRulePacks(campaignId)]).then(([mod, packs]) => {
      if (cancelled) return
      setInfo(packs)
      setRules(packs.ruleset === mod.default.ruleset.id ? loadRules(mod.default, packs.packs) : null)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [campaignId, refreshKey])

  return { rules, info, loading }
}
