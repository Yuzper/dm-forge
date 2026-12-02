// path: src/hooks/useSpells.ts
// The open campaign's spell list (src/data/spells.ts): its edition's spells with
// the books its Game Rules have on, minus the ones taken out, plus its home brew
// spells and the spells in the DM's rule packs. Until the Game Rules have
// loaded, every book counts as on (and there are no pack spells yet).
import { useEffect, useMemo } from 'react'
import { useStore } from '../store/store'
import { useGameRules } from '../store/gameRules'
import { campaignSpellList, type SpellList } from '../data/spells'
import { spellEdition, type CampaignRulesState } from '../../shared/rules/campaignSpells'
import type { PackDef } from '../../shared/rules/types'

const ALL_ON: CampaignRulesState = { booksOn: null, removedSpells: [], customSpells: [] }

export function useSpells(): SpellList {
  const campaignId = useStore(s => s.currentCampaign?.id)
  const system = useStore(s => s.currentCampaign?.system)
  const loadedFor = useGameRules(s => s.campaignId)
  const state = useGameRules(s => s.info?.state)
  const rulePacks = useGameRules(s => s.info?.packs)
  const load = useGameRules(s => s.load)
  useEffect(() => { if (campaignId != null) load(campaignId) }, [campaignId, load])
  const loaded = loadedFor === campaignId
  const current = loaded ? state : undefined
  const packs = loaded ? rulePacks : undefined
  return useMemo(() => campaignSpellList(spellEdition(system), current ?? ALL_ON, (packs ?? []) as PackDef[]), [system, current, packs])
}
