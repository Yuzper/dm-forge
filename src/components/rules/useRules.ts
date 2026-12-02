// path: src/components/rules/useRules.ts
// The campaign's rules as DM Forge sees them, through the same engine the
// player app runs: the SRD ruleset (loaded lazily — only these screens need it)
// plus the campaign's spell list (its edition's spells with its Game Rules:
// books, spells taken out, custom spells) and the DM's packs.
import { useEffect, useState } from 'react'
import { loadRules, type Rules } from '../../../shared/rules/engine'
import { campaignPacks, sourcesOffFor } from '../../../shared/rules/campaignSpells'
import { SPELL_DATASETS } from '../../data/spells'
import type { RulePacksInfo } from '../../types'

export function rulesFromInfo(base: Parameters<typeof loadRules>[0], info: RulePacksInfo): Rules | null {
  if (info.ruleset !== base.ruleset.id) return null
  const packs = campaignPacks(SPELL_DATASETS[info.edition], info.state, info.packs)
  return loadRules(base, packs, { sourcesOff: sourcesOffFor(packs, info.state.booksOn), removedSpells: info.state.removedSpells })
}

export function useRules(campaignId: number | undefined, refreshKey: number | string = 0) {
  const [rules, setRules] = useState<Rules | null>(null)
  const [info, setInfo] = useState<RulePacksInfo | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([import('../../../rulesets/dnd2014'), window.api.getRulePacks(campaignId)]).then(([mod, packs]) => {
      if (cancelled) return
      setInfo(packs)
      setRules(rulesFromInfo(mod.default, packs))
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [campaignId, refreshKey])

  return { rules, info, loading }
}
