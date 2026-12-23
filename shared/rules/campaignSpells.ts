// path: shared/rules/campaignSpells.ts
// A campaign's spell list, from its Game Rules: the edition's one spell list
// (src/data/spells/dnd2014.json or dnd2024.json), with the books the DM has on,
// minus the spells the DM took out, plus the DM's custom spells. DM Forge (spell
// links, stat blocks, the Game Rules page) and the push to the players' builder
// both build it here, so they can't disagree. The campaign's other Home Brew
// (classes, subclasses, species, backgrounds, feats: ./homebrew.ts) travels in
// the same pack.
import type { PackDef, SpellDef } from './types'
import { ALWAYS_ON_BOOKS, sourceIds } from './engine'
import { EMPTY_HOMEBREW, type HomebrewClass, type HomebrewSet } from './homebrew'

export type SpellEdition = '2014' | '2024'

// What a campaign stores (campaigns.rule_books, removed_spells and
// removed_subclasses, custom_spells, homebrew_entries). `booksOn` null = never chosen: every book
// is on, which is how campaigns from before Game Rules keep working unchanged.
export interface CampaignRulesState {
  booksOn: string[] | null
  removedSpells: string[]
  removedSubclasses?: string[]
  customSpells: SpellDef[]
  // Optional: absent in states made before Home Brew went past spells.
  homebrew?: HomebrewSet
}

// The book a new campaign starts with, per edition (the SRD is always on).
export const CORE_BOOKS: Record<SpellEdition, string[]> = { '2014': ['PHB'], '2024': ['XPHB'] }

export function spellEdition(system: string | null | undefined): SpellEdition {
  return system === 'D&D 5e 2024' ? '2024' : '2014'
}

// Shown as "Home Brew"; the ids (CUSTOM, custom:<slug>) stay as stored.
export const CUSTOM_BOOK = { id: 'CUSTOM', name: 'Home Brew (this campaign)' }

// The campaign's Home Brew as one pack, so the engine and the push treat it
// like any other: its spells, classes, subclasses, species, backgrounds and
// feats. Ids are
// "custom:<slug>", all in the always-on Home Brew book. `others` are the packs
// loaded before it, where a Home Brew class's borrowed spell lists come from.
export function homebrewPack(edition: SpellEdition, state: CampaignRulesState, others: PackDef[] = []): PackDef {
  const tag = <T extends object>(x: T) => ({ ...x, source: CUSTOM_BOOK.id })
  const pack: PackDef = {
    id: 'custom', name: 'Home Brew', extends: edition === '2024' ? 'dnd2024' : 'dnd2014', version: '1',
    sources: { [CUSTOM_BOOK.id]: CUSTOM_BOOK.name },
    spells: state.customSpells.map(tag),
  }
  const hb = state.homebrew ?? EMPTY_HOMEBREW
  if (hb.classes.length) pack.classes = hb.classes.map(tag)
  if (hb.subclasses.length) pack.subclasses = hb.subclasses.map(tag)
  if (hb.species.length) pack.species = hb.species.map(tag)
  if (hb.backgrounds.length) pack.backgrounds = hb.backgrounds.map(tag)
  if (hb.feats.length) pack.feats = hb.feats.map(tag)
  const classSpells = hb.classes.filter(c => c.spellcasting).map(c => ({ class: c.id, spells: homebrewClassSpells(c, [...others, pack]) }))
    .filter(e => e.spells.length)
  if (classSpells.length) pack.classSpells = classSpells
  return pack
}

// A Home Brew class's spells: every spell (in these packs) on the lists it
// borrows, plus the ones added, minus the ones taken off. Spells whose book is
// off are skipped later, by the engine.
export function homebrewClassSpells(c: HomebrewClass, packs: PackDef[]): string[] {
  const list = c.spellList
  if (!list) return []
  const from = new Set(list.classes)
  const out = new Set<string>()
  if (from.size) for (const p of packs) for (const s of Array.isArray(p?.spells) ? p.spells : []) {
    if (s && typeof s.id === 'string' && Array.isArray(s.classes) && s.classes.some(x => from.has(x))) out.add(s.id)
  }
  for (const id of list.add) out.add(id)
  for (const id of list.remove) out.delete(id)
  return [...out]
}

// Everything a campaign's rules are made of, in load order: the edition's spell
// list first (the rest may name its spells), what the non-SRD books hold
// besides spells, then the campaign's Home Brew, which may build on both (a Home
// Brew subclass for the Artificer).
export function campaignPacks(dataset: PackDef, state: CampaignRulesState, bookPacks: PackDef[]): PackDef[] {
  const edition: SpellEdition = dataset.extends === 'dnd2024' ? '2024' : '2014'
  const books = bookPacks.filter(p => p?.extends === dataset.extends)
  return [dataset, ...books, homebrewPack(edition, state, [dataset, ...books])]
}

// How many Home Brew entries of each kind the campaign has, for the Books card.
export function homebrewCounts(state: CampaignRulesState | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  if (!state) return out
  if (state.customSpells.length) out.spells = state.customSpells.length
  const hb = state.homebrew ?? EMPTY_HOMEBREW
  for (const k of ['classes', 'subclasses', 'species', 'backgrounds', 'feats'] as const) if (hb[k].length) out[k] = hb[k].length
  return out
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
  // Classes a book adds to spells while it's on (Tasha's expanded spell lists),
  // as the engine adds them (PackDef.classSpells).
  const more = new Map<string, string[]>()
  for (const p of packs) for (const e of Array.isArray(p.classSpells) ? p.classSpells : []) {
    if (!e || typeof e.class !== 'string' || !Array.isArray(e.spells)) continue
    const books = sourceIds(e.source)
    if (books.length && books.every(id => off.has(id))) continue
    for (const sid of e.spells) more.set(sid, [...(more.get(sid) ?? []), e.class])
  }
  const out: { spell: SpellDef; status: SpellStatus }[] = []
  const seen = new Set<string>()
  for (const p of packs) for (const def of p.spells ?? []) {
    if (seen.has(def.id)) continue
    seen.add(def.id)
    const add = (more.get(def.id) ?? []).filter(c => !def.classes.includes(c))
    const spell = add.length ? { ...def, classes: [...def.classes, ...new Set(add)] } : def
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
