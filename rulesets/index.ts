// The rulesets the character builder runs, by id, loaded only when a campaign
// uses one (each is several hundred KB). The player app and DM Forge's rules
// screens both go through here; which id a campaign has comes from its D&D
// version (electron/main/ipc/rules.ts rulesetFor).
import type { RulesetBundle } from '../shared/rules/types'

const LOADERS: Record<string, () => Promise<{ default: RulesetBundle }>> = {
  dnd2014: () => import('./dnd2014'),
  dnd2024: () => import('./dnd2024'),
}

export const hasRuleset = (id: string | null | undefined): id is string => !!id && Object.prototype.hasOwnProperty.call(LOADERS, id)

export async function loadRuleset(id: string | null | undefined): Promise<RulesetBundle | null> {
  return hasRuleset(id) ? (await LOADERS[id]()).default : null
}
