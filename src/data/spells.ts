// path: src/data/spells.ts
// The two spell datasets — one per edition, in the rules format (shared/rules
// SpellDef), every spell once; one that books print differently has an entry
// per printing ("Booming Blade (SCAG)"):
//   2014: spells/dnd2014.json (SRD spells + the other books', tagged by book)
//   2024: spells/dnd2024.json
// and a campaign's spell list built from them by its Game Rules (books on,
// spells taken out, home brew spells) plus the spells in the books' content,
// for DM Forge's spell links, hover cards and stat blocks. The push builds the
// same list (electron/main/ipc/rules.ts) with the same shared code, so DM Forge
// and the players' builder always agree.
import d2014 from './spells/dnd2014.json'
import d2024 from './spells/dnd2024.json'
import { campaignPacks, spellStatuses, type CampaignRulesState, type SpellEdition, type SpellStatus } from '../../shared/rules/campaignSpells'
import { sourceIds } from '../../shared/rules/engine'
import type { PackDef, SpellDef } from '../../shared/rules/types'
import type { Spell } from '../components/SpellCard'

export const SPELL_DATASETS: Record<SpellEdition, PackDef> = {
  '2014': d2014 as unknown as PackDef,
  '2024': d2024 as unknown as PackDef,
}

// A spell as the hover card and stat blocks show it.
export const cardSpell = (s: SpellDef): Spell => ({
  name: s.name, level: s.level, school: s.school, casting_time: s.castingTime, range: s.range,
  components: s.components, duration: s.duration, desc: s.desc, higher_levels: s.higherLevels,
})

export interface CampaignSpell { def: SpellDef; spell: Spell; status: SpellStatus }

export interface SpellList {
  // Spells in play in this campaign (by level, then name): what pickers offer.
  all: Spell[]
  // Every spell of the edition, its custom spells included, with its status.
  entries: CampaignSpell[]
  // Any spell by name or alias, case-insensitive — in play or not, so an old
  // reference to a spell the DM took out still shows its card.
  find: (name: string) => Spell | undefined
  entryOf: (name: string) => CampaignSpell | undefined
}

const byLevelName = (a: { level: number; name: string }, b: { level: number; name: string }) =>
  a.level - b.level || a.name.localeCompare(b.name)

// Rule packs are typed by hand, and this list backs every spell link and stat
// block: keep only the spells it can show, so one half-written entry can't
// break them (Game Rules → Rule packs lists what's wrong with it). A pack with
// a malformed id is left out whole, as the players' builder leaves it out.
function showablePackSpells(pack: PackDef): PackDef | null {
  if (!pack || typeof pack !== 'object' || typeof pack.id !== 'string' || !/^[a-z0-9-]+$/.test(pack.id)) return null
  const spells = (Array.isArray(pack.spells) ? pack.spells : [])
    .filter((s): s is SpellDef => !!s && typeof s === 'object' && typeof s.id === 'string'
      && typeof s.name === 'string' && s.name.trim() !== ''
      && Number.isInteger(s.level) && s.level >= 0 && s.level <= 9 && typeof s.desc === 'string')
    .map(s => (Array.isArray(s.classes) ? s : { ...s, classes: [] }))
  return { ...pack, spells }
}

export function campaignSpellList(edition: SpellEdition, state: CampaignRulesState, bookPacks: PackDef[] = []): SpellList {
  const usable = bookPacks.map(showablePackSpells).filter((p): p is PackDef => p !== null)
  const packs = campaignPacks(SPELL_DATASETS[edition], state, usable)
  const entries = spellStatuses(packs, state)
    .map(({ spell, status }) => ({ def: spell, spell: cardSpell(spell), status }))
    .sort((a, b) => byLevelName(a.def, b.def))
  const byName = new Map<string, CampaignSpell>()
  for (const e of entries) {
    for (const n of [e.def.name, ...(e.def.aliases ?? [])]) {
      const k = n.trim().toLowerCase()
      // A spell in play wins over one that isn't, for the same name.
      if (!byName.has(k) || (byName.get(k)!.status !== 'on' && e.status === 'on')) byName.set(k, e)
    }
  }
  return {
    all: entries.filter(e => e.status === 'on').map(e => e.spell),
    entries,
    find: name => byName.get(name.trim().toLowerCase())?.spell,
    entryOf: name => byName.get(name.trim().toLowerCase()),
  }
}

// The book(s) a spell is from, as ids.
export const spellBooks = (s: SpellDef): string[] => sourceIds(s.source)
