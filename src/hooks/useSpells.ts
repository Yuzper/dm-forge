// path: src/hooks/useSpells.ts
// The open campaign's spell list (src/data/spells.ts): its edition's spells with
// the books its Game Rules have on, minus the ones taken out, plus its home brew
// spells and the spells in the books' content. Until the Game Rules have
// loaded, every book counts as on (and those spells aren't there yet).
import { useEffect, useMemo } from 'react'
import { useStore } from '../store/store'
import { useGameRules } from '../store/gameRules'
import { campaignSpellList, type SpellList } from '../data/spells'
import { spellEdition, type CampaignRulesState } from '../../shared/rules/campaignSpells'
import type { PackDef } from '../../shared/rules/types'

/** Whether the open campaign plays by the 2024 rules, which word spell levels differently. */
export function useIs2024(): boolean {
  return useStore(s => spellEdition(s.currentCampaign?.system)) === '2024'
}

const ALL_ON: CampaignRulesState = { booksOn: null, removedSpells: [], customSpells: [] }

export function useSpells(): SpellList {
  const campaignId = useStore(s => s.currentCampaign?.id)
  const system = useStore(s => s.currentCampaign?.system)
  const loadedFor = useGameRules(s => s.campaignId)
  const state = useGameRules(s => s.info?.state)
  const bookPacks = useGameRules(s => s.info?.packs)
  const load = useGameRules(s => s.load)
  const edition = useGameRules(s => s.info?.edition)
  // The books' content is per edition, so changing the campaign's D&D version
  // fetches it again.
  useEffect(() => {
    if (campaignId != null) load(campaignId, loadedFor === campaignId && edition != null && edition !== spellEdition(system))
  }, [campaignId, system, edition, loadedFor, load])
  const loaded = loadedFor === campaignId
  const current = loaded ? state : undefined
  const packs = loaded ? bookPacks : undefined
  return useMemo(() => campaignSpellList(spellEdition(system), current ?? ALL_ON, (packs ?? []) as PackDef[]), [system, current, packs])
}
