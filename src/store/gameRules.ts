// path: src/store/gameRules.ts
// The open campaign's Game Rules (books on, spells taken out, custom spells),
// loaded once and shared by the Game Rules page, spell links and stat blocks, so
// a change on the page shows everywhere at once. The database is the truth; this
// only mirrors it (electron/main/ipc/rules.ts).
import { createStore } from 'zustand/vanilla'
import { useStore as useZustandStore } from 'zustand'
import type { GameRulesInfo } from '../types'
import type { CampaignRulesState } from '../../shared/rules/campaignSpells'
import type { SpellDef } from '../../shared/rules/types'
import type { HomebrewEntry, HomebrewKind } from '../../shared/rules/homebrew'

interface GameRulesSlice {
  campaignId: number | null
  info: GameRulesInfo | null
  error: string
  load: (campaignId: number, force?: boolean) => Promise<void>
  setBooks: (ids: string[] | null) => Promise<void>
  setRemoved: (spellId: string, removed: boolean) => Promise<void>
  setSubclassRemoved: (subclassId: string, removed: boolean) => Promise<void>
  saveCustom: (spell: Partial<SpellDef>) => Promise<SpellDef | null>
  deleteCustom: (spellId: string) => Promise<void>
  saveHomebrew: (kind: HomebrewKind, entry: unknown) => Promise<HomebrewEntry | null>
  deleteHomebrew: (entryId: string) => Promise<void>
}

let inFlight: { campaignId: number; promise: Promise<void> } | null = null

export const gameRulesStore = createStore<GameRulesSlice>()((set, get) => {
  // Every change returns the campaign's new state; keep the rest of `info`.
  const apply = (campaignId: number, state: CampaignRulesState) => {
    const { info } = get()
    if (get().campaignId === campaignId && info) set({ info: { ...info, state }, error: '' })
  }
  const guard = async (fn: (campaignId: number) => Promise<void>) => {
    const id = get().campaignId
    if (id == null) return
    try { await fn(id) } catch (e: any) { set({ error: e?.message ?? String(e) }) }
  }
  return {
    campaignId: null,
    info: null,
    error: '',
    load: (campaignId, force = false) => {
      if (!force && get().campaignId === campaignId && get().info) return Promise.resolve()
      if (!force && inFlight?.campaignId === campaignId) return inFlight.promise
      if (get().campaignId !== campaignId) set({ campaignId, info: null })
      const promise = window.api.getGameRules(campaignId)
        .then(info => { if (get().campaignId === campaignId) set({ info, error: '' }) })
        .catch((e: any) => set({ error: e?.message ?? String(e) }))
        .finally(() => { if (inFlight?.promise === promise) inFlight = null })
      inFlight = { campaignId, promise }
      return promise
    },
    setBooks: ids => guard(async id => apply(id, await window.api.setRuleBooks(id, ids))),
    setRemoved: (spellId, removed) => guard(async id => apply(id, await window.api.setSpellRemoved(id, spellId, removed))),
    setSubclassRemoved: (subclassId, removed) => guard(async id => apply(id, await window.api.setSubclassRemoved(id, subclassId, removed))),
    saveCustom: async spell => {
      const id = get().campaignId
      if (id == null) return null
      try {
        const r = await window.api.saveCustomSpell(id, spell)
        apply(id, r.state)
        return r.spell
      } catch (e: any) { set({ error: e?.message ?? String(e) }); return null }
    },
    deleteCustom: spellId => guard(async id => apply(id, await window.api.deleteCustomSpell(id, spellId))),
    saveHomebrew: async (kind, entry) => {
      const id = get().campaignId
      if (id == null) return null
      try {
        const r = await window.api.saveHomebrew(id, kind, entry)
        apply(id, r.state)
        return r.entry
      } catch (e: any) { set({ error: e?.message ?? String(e) }); return null }
    },
    deleteHomebrew: entryId => guard(async id => apply(id, await window.api.deleteHomebrew(id, entryId))),
  }
})

export function useGameRules<T>(select: (s: GameRulesSlice) => T): T {
  return useZustandStore(gameRulesStore, select)
}
