// path: shared/rules/campaignSpells.ts
// A campaign's spell list, from its Game Rules: the edition's one spell list
// (src/data/spells/dnd2014.json or dnd2024.json), with the books the DM has on,
// minus the spells the DM took out, plus the DM's custom spells. DM Forge (spell
// links, stat blocks, the Game Rules page) and the push to the players' builder
// both build it here, so they can't disagree.
import type { PackDef, SpellDef } from './types'
import { ALWAYS_ON_BOOKS, sourceIds } from './engine'

export type SpellEdition = '2014' | '2024'

// What a campaign stores (campaigns.rule_books, campaigns.removed_spells,
// custom_spells). `booksOn` null = never chosen: every book is on, which is how
// campaigns from before Game Rules keep working unchanged.
export interface CampaignRulesState {
  booksOn: string[] | null
  removedSpells: string[]
  customSpells: SpellDef[]
}

// The book a new campaign starts with, per edition (the SRD is always on).
export const CORE_BOOKS: Record<SpellEdition, string[]> = { '2014': ['PHB'], '2024': ['XPHB'] }

export function spellEdition(system: string | null | undefined): SpellEdition {
  return system === 'D&D 5e 2024' ? '2024' : '2014'
}

// Shown as "Home Brew"; the ids (CUSTOM, custom:<slug>) stay as stored.
export const CUSTOM_BOOK = { id: 'CUSTOM', name: 'Home Brew (this campaign)' }

// The custom spells as a pack, so the engine and the push treat them like any
// other spell. Ids are "custom:<slug>".
export function customSpellsPack(edition: SpellEdition, spells: SpellDef[]): PackDef {
  return {
    id: 'custom', name: 'Home Brew spells', extends: edition === '2024' ? 'dnd2024' : 'dnd2014', version: '1',
    sources: { [CUSTOM_BOOK.id]: CUSTOM_BOOK.name },
    spells: spells.map(s => ({ ...s, source: CUSTOM_BOOK.id })),
  }
}

// Everything a campaign's rules are made of, in load order: the edition's spell
// list first (packs may name its spells), the custom spells, then the DM's
// rule packs for that ruleset.
export function campaignPacks(dataset: PackDef, state: CampaignRulesState, privatePacks: PackDef[]): PackDef[] {
  const edition: SpellEdition = dataset.extends === 'dnd2024' ? '2024' : '2014'
  return [dataset, customSpellsPack(edition, state.customSpells), ...privatePacks.filter(p => p?.extends === dataset.extends)]
}

// Every book id the packs name, minus the ones that are always on.
export function switchableBooks(packs: PackDef[]): { id: string; name: string }[] {
  const seen = new Map<string, string>()
  for (const p of packs) for (const [id, name] of Object.entries(p.sources ?? {})) {
    if (!ALWAYS_ON_BOOKS.has(id) && !seen.has(id)) seen.set(id, name)
  }
  return [...seen].map(([id, name]) => ({ id, name }))
}

// The engine wants the books that are OFF.
export function sourcesOffFor(packs: PackDef[], booksOn: string[] | null): string[] {
  if (booksOn == null) return []
  const on = new Set(booksOn)
  return switchableBooks(packs).map(b => b.id).filter(id => !on.has(id))
}

export type SpellStatus = 'on' | 'book-off' | 'removed'

// Each spell of the campaign's lists with whether it's in play, and why not.
export function spellStatuses(packs: PackDef[], state: Pick<CampaignRulesState, 'booksOn' | 'removedSpells'>): { spell: SpellDef; status: SpellStatus }[] {
  const off = new Set(sourcesOffFor(packs, state.booksOn))
  const removed = new Set(state.removedSpells)
  const out: { spell: SpellDef; status: SpellStatus }[] = []
  const seen = new Set<string>()
  for (const p of packs) for (const spell of p.spells ?? []) {
    if (seen.has(spell.id)) continue
    seen.add(spell.id)
    const ids = sourceIds(spell.source).filter(id => !ALWAYS_ON_BOOKS.has(id))
    const bookOff = ids.length > 0 && sourceIds(spell.source).every(id => off.has(id))
    out.push({ spell, status: bookOff ? 'book-off' : removed.has(spell.id) ? 'removed' : 'on' })
  }
  return out
}

// "Fireball" -> "custom:fireball", unique among `taken`.
export function customSpellId(name: string, taken: Set<string>): string {
  const base = `custom:${name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'spell'}`
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}
