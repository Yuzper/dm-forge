// path: src/components/rules/useRules.ts
// The campaign's rules as DM Forge sees them, through the same engine the
// player app runs: the SRD ruleset (loaded lazily — only these screens need it)
// plus the campaign's spell list (its edition's spells with its Game Rules:
// books, spells taken out, Home Brew) and the books' content.
import { useEffect, useState } from 'react'
import { loadRuleset } from '../../../rulesets'
import { loadRules, type Rules } from '../../../shared/rules/engine'
import { campaignPacks, sourcesOffFor } from '../../../shared/rules/campaignSpells'
import { SPELL_DATASETS } from '../../data/spells'
import type { GameRulesInfo } from '../../types'

export function rulesFromInfo(base: Parameters<typeof loadRules>[0], info: GameRulesInfo): Rules | null {
  if (info.ruleset !== base.ruleset.id) return null
  const packs = campaignPacks(SPELL_DATASETS[info.edition], info.state, info.packs)
  return loadRules(base, packs, { sourcesOff: sourcesOffFor(packs, info.state.booksOn), removedSpells: info.state.removedSpells, removedSubclasses: info.state.removedSubclasses })
}

export function useRules(campaignId: number | undefined, refreshKey: number | string = 0) {
  const [rules, setRules] = useState<Rules | null>(null)
  const [info, setInfo] = useState<GameRulesInfo | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    window.api.getGameRules(campaignId).then(async info => {
      const base = await loadRuleset(info.ruleset)
      if (cancelled) return
      setInfo(info)
      setRules(base && rulesFromInfo(base, info))
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [campaignId, refreshKey])

  return { rules, info, loading }
}
