// path: src/data/monsters.ts
// The bestiaries — one dataset per edition, like the spells (src/data/spells/):
//   2014: monsters/dnd2014.json (SRD 5.1, from rulesets/tools/import-srd-monsters-2014.mjs)
//   2024: monsters/dnd2024.json (SRD 5.2.1, from rulesets/tools/import-srd-monsters-2024.mjs)
// Only the wiki's Bestiary view needs a dataset, so it's loaded on demand
// instead of riding in the startup bundle.
//
// The wiki keeps one creature article per creature, its stat blocks as variants.
// Monsters that share a "group" in the dataset (a dragon's four ages, Goblin →
// Goblin Warrior, Goblin Boss, a Skeleton and its Minotaur and Warhorse kin)
// become one article that way.
import type { StatBlock } from '../types'
import { DEFAULT_STATBLOCK } from '../types'
import { CR_OPTIONS, crToXp } from '../utils/encounterBudget'
import { getTrackTags } from '../../shared/tracks'

export interface BestiaryMonster {
  id: string                    // "dnd2014:<index>", "dnd2024:<index>"
  name: string
  source: string                // a key of BestiaryData.sources, e.g. "SRD"
  group?: string                // the article it joins, when not its own
  size: string                  // as printed: "Large", "Medium or Small"
  type: string                  // lowercase, as printed: "dragon", "swarm of Tiny beasts"
  subtype?: string
  alignment: string
  cr: string                    // as CR_OPTIONS spells it: "1/4", "12"
  desc?: string
  statblock: Partial<StatBlock> // empty fields left out; DEFAULT_STATBLOCK fills them
}

export interface BestiaryData {
  id: string
  name: string
  version: string
  sources: Record<string, string>
  attribution: string
  monsters: BestiaryMonster[]
}

export type BestiaryEdition = '2014' | '2024'

export interface BestiaryChoice {
  edition: BestiaryEdition
  label: string                 // what the Bestiary calls it
}

// Which bestiary a campaign gets, or null when its system has none.
export function bestiaryFor(system: string | null | undefined): BestiaryChoice | null {
  if (system === 'D&D 5e 2014') return { edition: '2014', label: 'SRD 5.1 bestiary' }
  if (system === 'D&D 5e 2024') return { edition: '2024', label: 'SRD 5.2.1 bestiary' }
  return null
}

const loaders: Record<BestiaryEdition, () => Promise<{ default: unknown }>> = {
  '2014': () => import('./monsters/dnd2014.json'),
  '2024': () => import('./monsters/dnd2024.json'),
}
const loaded = new Map<BestiaryEdition, Promise<BestiaryData>>()

export function loadBestiary(edition: BestiaryEdition): Promise<BestiaryData> {
  let p = loaded.get(edition)
  if (!p) {
    p = loaders[edition]().then(m => m.default as BestiaryData)
    // A failed load can be retried by opening the picker again.
    p.catch(() => loaded.delete(edition))
    loaded.set(edition, p)
  }
  return p
}

// ── Articles-to-be ────────────────────────────────────────────────────────────

/** One wiki creature article: a group's monsters (or a lone monster) as its variants. */
export interface BestiaryCreature {
  title: string
  variants: BestiaryMonster[]   // by CR, then name
}

export const crRank = (cr: string): number => CR_OPTIONS.indexOf(cr)

export function groupBestiary(monsters: BestiaryMonster[]): BestiaryCreature[] {
  const byTitle = new Map<string, BestiaryMonster[]>()
  for (const m of monsters) {
    const title = m.group ?? m.name
    const list = byTitle.get(title)
    if (list) list.push(m)
    else byTitle.set(title, [m])
  }
  return [...byTitle].map(([title, variants]) => ({
    title,
    variants: variants.sort((a, b) => crRank(a.cr) - crRank(b.cr) || a.name.localeCompare(b.name)),
  })).sort((a, b) => a.title.localeCompare(b.title))
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/** The wiki's Creature_Type value: "dragon" → "Dragon", a swarm of beasts → "Beast". */
export function creatureType(m: Pick<BestiaryMonster, 'type'>): string {
  const swarm = /^swarm of \S+ (\S+)$/i.exec(m.type)
  return swarm ? cap(swarm[1].replace(/^beasts$/i, 'beast')) : cap(m.type)
}

/** The sizes a monster can be: 2024 prints "Medium or Small" for many. */
export const sizesOf = (m: Pick<BestiaryMonster, 'size'>): string[] => m.size.split(' or ').map(cap)

/** "Large dragon, lawful evil" / "Medium humanoid (human, shapechanger), chaotic evil" */
export function typeLine(m: BestiaryMonster): string {
  return `${m.size} ${m.type}${m.subtype ? ` (${m.subtype})` : ''}, ${m.alignment}`
}

export function crLabel(cr: string): string {
  const xp = crToXp(cr)
  return xp == null ? `CR ${cr}` : `CR ${cr} (${xp.toLocaleString('en')} XP)`
}

/** "CR 2" or "CR 2–24" */
export function crRange(c: BestiaryCreature): string {
  const first = c.variants[0].cr, last = c.variants[c.variants.length - 1].cr
  return first === last ? `CR ${first}` : `CR ${first}–${last}`
}

/** The monster the article is about: the one named like it, or its lowest CR. */
const mainMonster = (c: BestiaryCreature) => c.variants.find(v => v.name === c.title) ?? c.variants[0]

/** A full stat block, as the wiki stores it on a variant. */
export const fullStatBlock = (m: BestiaryMonster): StatBlock => ({ ...DEFAULT_STATBLOCK, ...m.statblock })

/**
 * Variant records as creature articles store them. `offset` keeps ids distinct when they're appended to
 * an article that already has variants.
 */
export function toVariants(monsters: BestiaryMonster[], offset = 0) {
  const now = Date.now()
  return monsters.map((m, i) => ({
    id: `variant_${now}_${offset + i}`,
    name: m.name,
    cr: m.cr,
    statblock: fullStatBlock(m),
    loot_table_id: null,
    loot_table: JSON.stringify({ name: m.name, items: [] }),
  }))
}

type TipTapText = { type: 'text'; text: string; marks?: { type: string }[] }
type TipTapParagraph = { type: 'paragraph'; content: TipTapText[] }

/**
 * The article text: per variant, "Name." in bold and its type line in italics,
 * then its description. A description several variants share is given once.
 */
export function creatureContent(c: BestiaryCreature): string {
  const content: TipTapParagraph[] = []
  const said = new Set<string>()
  for (const m of c.variants) {
    content.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: `${m.name}. `, marks: [{ type: 'bold' }] },
        { type: 'text', text: `${typeLine(m)}.`, marks: [{ type: 'italic' }] },
      ],
    })
    const desc = m.desc?.trim()
    if (!desc || said.has(desc)) continue
    said.add(desc)
    for (const para of desc.split(/\n+/).map(s => s.trim()).filter(Boolean)) {
      content.push({ type: 'paragraph', content: [{ type: 'text', text: para }] })
    }
  }
  return JSON.stringify({ type: 'doc', content })
}

/** The tracks and tags a new creature article gets. */
export function creatureTracksAndTags(c: BestiaryCreature): { tracks: Record<string, string>; tags: string[] } {
  const main = mainMonster(c)
  const tracks: Record<string, string> = { Creature_Type: creatureType(main) }
  const sizes = new Set(c.variants.map(v => v.size))
  if (sizes.size === 1) tracks.Size = sizesOf(main)[0]
  const subtypes = c.variants
    .flatMap(v => (v.subtype ?? '').split(','))
    .map(s => s.trim().toLowerCase())
    .filter(s => s && s !== 'any race')
    .map(s => s.replace(/\s+/g, '-'))
  return { tracks, tags: [...new Set([...subtypes, ...getTrackTags(tracks)])] }
}

/** The bundled portrait for a title, from window.api.listCreatureImages(). */
export const portraitFor = (title: string, images: Record<string, string>): string | null =>
  images[title.toLowerCase().replace(/\s+/g, '-')] ?? null
