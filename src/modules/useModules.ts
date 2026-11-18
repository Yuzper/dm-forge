// path: src/modules/useModules.ts
// The current campaign's modules, for components. See registry.ts.
import { useCallback, useMemo } from 'react'
import { useStore } from '../store/store'
import { parseModules, isModuleOn, writeModules, moduleForView, type ModuleId, type ModuleState } from './registry'
import { NAV_ITEMS, type NavItem } from '../constants/sections'

export function useModules() {
  const json = useStore(s => s.currentCampaign?.modules)
  return useMemo(() => {
    const state = parseModules(json)
    return {
      state,
      isOn: (id: ModuleId) => isModuleOn(state, id),
      /** False only for a view that belongs to a module that's off. */
      viewOn: (view: string) => { const m = moduleForView(view); return !m || isModuleOn(state, m) },
    }
  }, [json])
}

/** The sections the current campaign shows, in nav order. */
export function useNavSections(): NavItem[] {
  const { viewOn } = useModules()
  return useMemo(() => NAV_ITEMS.filter(item => viewOn(item.view)), [viewOn])
}

/** Changes the current campaign's module choices. */
export function useSetModules() {
  const campaign = useStore(s => s.currentCampaign)
  const updateCampaign = useStore(s => s.updateCampaign)
  return useCallback(async (patch: Partial<ModuleState>) => {
    if (!campaign) return
    await updateCampaign(campaign.id, { modules: writeModules(campaign.modules, patch) })
  }, [campaign, updateCampaign])
}
