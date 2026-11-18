// path: src/modules/current.ts
// The current campaign's modules for code outside React: store actions, menu
// builders, editor plugins. Read at call time, so it is never stale; components
// should use useModules() instead, which re-renders on change.
import { sharedStore } from '../store/shared'
import { parseModules, isModuleOn, type ModuleId } from './registry'

export function moduleOnNow(id: ModuleId): boolean {
  return isModuleOn(parseModules(sharedStore.getState().currentCampaign?.modules), id)
}
