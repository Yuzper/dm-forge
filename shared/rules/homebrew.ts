// path: shared/rules/homebrew.ts
// Home Brew character options: the classes, subclasses, species, backgrounds
// and feats a DM makes in Game Rules > Home Brew, per campaign (table
// homebrew_entries; Home Brew spells stay in custom_spells). They're stored in
// the rules format (./types.ts) plus a few editor-only fields, and join the
// campaign's rules in the "custom" pack (campaignSpells.ts homebrewPack), in the
// always-on Home Brew book, so the engine, DM Forge and the players' builder
// treat them like any pack entry.
//
// Ids: an entry is "custom:<slug>", unique across every kind and the spells.
// Features, options and choices the DM adds get "custom:f-<random>" in the
// editor and keep it across edits, so builds keep their picks. The features a
// class editor makes from its settings (the subclass pick, the subclass's
// feature levels, Ability Score Improvements) are "<class id>:<what>" and are
// made again on every save (finishClass).
//
// The two editions differ where the rules do: a 2024 background has its three
// abilities and an Origin feat instead of a feature, a 2024 feat has a category,
// and a 2024 caster has a table of prepared spells.
import {
  ABILITIES,
  type Ability, type BackgroundDef, type Choice, type ChoiceKind, type ClassDef, type Economy, type FeatCategory, type FeatDef, type Feature,
  type Grant, type NamedChoice, type Option, type SpeciesDef, type SpellcastingDef, type SubclassDef, type SubclassSpell,
} from './types'

export type HomebrewEdition = '2014' | '2024'
export type HomebrewKind = 'class' | 'subclass' | 'species' | 'background' | 'feat'

// A Home Brew class's spell list: every spell on the lists of `classes` (the
// Wizard's…), plus `add`, minus `remove`. Turned into the pack's classSpells.
export interface HomebrewSpellList { classes: string[]; add: string[]; remove: string[] }

export type HomebrewClass = ClassDef & {
  asiLevels?: number[]            // class levels with an Ability Score Improvement
  subclassLevels?: number[]       // later class levels where the subclass adds a feature
  subclassDesc?: string           // the subclass pick's text
  spellList?: HomebrewSpellList
}
export type HomebrewSubclass = SubclassDef

export interface HomebrewSet {
  classes: HomebrewClass[]
  subclasses: HomebrewSubclass[]
  species: SpeciesDef[]
  backgrounds: BackgroundDef[]
  feats: FeatDef[]
}

export type HomebrewEntry = HomebrewClass | HomebrewSubclass | SpeciesDef | BackgroundDef | FeatDef

export const EMPTY_HOMEBREW: HomebrewSet = { classes: [], subclasses: [], species: [], backgrounds: [], feats: [] }

export const HOMEBREW_KINDS: Record<HomebrewKind, { list: keyof HomebrewSet; one: string; many: string }> = {
  class: { list: 'classes', one: 'class', many: 'classes' },
  subclass: { list: 'subclasses', one: 'subclass', many: 'subclasses' },
  species: { list: 'species', one: 'species', many: 'species' },
  background: { list: 'backgrounds', one: 'background', many: 'backgrounds' },
  feat: { list: 'feats', one: 'feat', many: 'feats' },
}
export const KIND_ORDER: HomebrewKind[] = ['class', 'subclass', 'species', 'background', 'feat']

// In the 2024 rules the one at 19 is the Epic Boon.
export const DEFAULT_ASI_LEVELS = [4, 8, 12, 16, 19]
export const EPIC_BOON_LEVEL = 19

// ── Ids ──────────────────────────────────────────────────────────────────────

// "Storm Warden" -> "custom:storm-warden", unique among `taken`.
export function homebrewId(name: string, taken: Set<string>, fallback = 'entry'): string {
  const base = `custom:${name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || fallback}`
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}

// A new id for a feature, option or choice the DM adds ("custom:f-k3j9x0qa").
export function newPartId(prefix: 'f' | 'o' | 'c' = 'f'): string {
  return `custom:${prefix}-${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`
}

const PART_ID = /^custom:[a-z0-9][a-z0-9:_-]{0,100}$/
const ENTRY_ID = /^custom:[a-z0-9][a-z0-9-]{0,80}$/
const REF_ID = /^[a-z0-9-]+:[a-z0-9:_-]{1,100}$/       // any entry of any pack ("dnd2014:wizard")
const PROF_ID = /^(skill|save|armor|weapon|tool|language):[a-z0-9-]{1,60}$/
const COUNTER = /^[a-z][a-z0-9_]{0,40}$/

// ── Spell slots ──────────────────────────────────────────────────────────────

// The full caster's table (and the multiclass one), by caster level.
export const FULL_CASTER_SLOTS: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
].map(r => [...r, ...Array(9 - r.length).fill(0)])

// The warlock's Pact Magic, by class level.
export const PACT_TABLE: { count: number; level: number }[] = Array.from({ length: 20 }, (_, i) => ({
  count: i === 0 ? 1 : i < 10 ? 2 : i < 16 ? 3 : 4,
  level: Math.min(5, Math.floor(i / 2) + 1),
}))

// A class's own slot table, by class level: a full caster's is the table
// above; a half caster's (Paladin) starts at 2nd level, or at 1st rounded up
// (Artificer, and every 2024 one); a third caster's (Eldritch Knight) at 3rd.
export function slotTable(progression: 'full' | 'half' | 'third', roundUp = false): number[][] {
  const none = Array(9).fill(0)
  return Array.from({ length: 20 }, (_, i) => {
    const n = i + 1
    const casterLevel = progression === 'full' ? n
      : progression === 'half' ? (n === 1 && !roundUp ? 0 : Math.ceil(n / 2))
        : n < 3 ? 0 : Math.ceil(n / 3)
    return casterLevel ? [...FULL_CASTER_SLOTS[casterLevel - 1]] : [...none]
  })
}

// ── Class features the editor makes ──────────────────────────────────────────

const autoPrefix = (classId: string) => `${classId}:`

// The features the DM wrote, each with the class level it comes at (in level
// order). Leaves out the ones the class's settings make.
export function userFeatures(def: { id?: string; levels?: Record<string, string[]>; features?: Record<string, Feature> }): { level: number; feature: Feature }[] {
  const auto = def.id ? autoPrefix(def.id) : null
  const out: { level: number; feature: Feature }[] = []
  const seen = new Set<string>()
  for (const [lvl, ids] of Object.entries(def.levels ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    for (const id of ids ?? []) {
      const f = def.features?.[id]
      if (!f || seen.has(id) || (auto && id.startsWith(auto))) continue
      seen.add(id)
      out.push({ level: Number(lvl), feature: f })
    }
  }
  return out
}

// `levels` and `features` holding just these features.
export function featureMaps(list: { level: number; feature: Feature }[]): { levels: Record<string, string[]>; features: Record<string, Feature> } {
  const levels: Record<string, string[]> = {}
  const features: Record<string, Feature> = {}
  for (const { level, feature } of list) {
    if (features[feature.id]) continue
    ;(levels[String(level)] ??= []).push(feature.id)
    features[feature.id] = feature
  }
  return { levels, features }
}

const ASI_TEXT = 'You can increase one ability score of your choice by 2, or you can increase two ability scores of your choice by 1. As normal, you can’t increase an ability score above 20 using this feature.'

const ASI_TEXT_24 = 'You gain the Ability Score Improvement feat (one ability score by 2, or two by 1) or another feat of your choice for which you qualify.'
const BOON_TEXT = 'You gain an Epic Boon feat or another feat of your choice for which you qualify.'

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

// The class with its settings turned into features: the subclass pick at
// `subclassLevel` (none when that's 0), a hidden marker at each later
// subclass level, and an Ability Score Improvement at each `asiLevels`.
export function finishClass(c: HomebrewClass, edition: HomebrewEdition = '2014'): HomebrewClass {
  const e24 = edition === '2024'
  const user = userFeatures(c)
  const levels: Record<string, string[]> = {}
  for (let n = 1; n <= 20; n++) levels[String(n)] = []
  const features: Record<string, Feature> = {}
  const put = (n: number, f: Feature) => { levels[String(n)].push(f.id); features[f.id] = f }
  const title = c.subclassTitle || 'Subclass'
  const later = (c.subclassLevels ?? []).filter(n => n > c.subclassLevel)
  if (c.subclassLevel > 0 && e24) {
    put(c.subclassLevel, {
      id: `${c.id}:subclass`, name: title === 'Subclass' ? `${c.name || 'Class'} Subclass` : title,
      desc: c.subclassDesc?.trim() || `You gain a ${c.name || 'class'} subclass of your choice. It gives you its features at level ${c.subclassLevel}${later.length ? ` and again at level${later.length === 1 ? '' : 's'} ${later.join(', ')}` : ''}.`,
    })
  } else if (c.subclassLevel > 0) {
    put(c.subclassLevel, {
      id: `${c.id}:subclass`, name: title,
      desc: c.subclassDesc?.trim() || `At ${ordinal(c.subclassLevel)} level, you choose your ${title.toLowerCase()}. It gives you features at ${ordinal(c.subclassLevel)} level${later.length ? ` and again at ${later.map(ordinal).join(', ')} level` : ''}.`,
    })
  }
  for (const { level, feature } of user) put(level, feature)
  if (c.subclassLevel > 0) {
    for (const n of later) put(n, { id: `${c.id}:subclass-${n}`, name: `${title} feature`, desc: `You gain a feature from your ${title.toLowerCase()}.`, hidden: true })
  }
  for (const n of c.asiLevels ?? []) {
    const boon = e24 && n >= EPIC_BOON_LEVEL
    put(n, {
      id: `${c.id}:asi-${n}`, name: boon ? 'Epic Boon' : 'Ability Score Improvement',
      desc: boon ? BOON_TEXT : e24 ? ASI_TEXT_24 : ASI_TEXT, choice: { kind: 'asi', pick: 1 },
    })
  }
  return { ...c, levels, features }
}

// ── Cleaning what the editor sends ───────────────────────────────────────────
// The editor is DM Forge's own, but a half-made entry mustn't break the engine
// for the players: everything is coerced to the shapes the engine reads.

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '')
const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d
}
const strs = (v: unknown, ok: (s: string) => boolean = () => true, max = 400): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 120 && ok(x)))].slice(0, max) : []
const isAbility = (x: unknown): x is Ability => ABILITIES.includes(x as Ability)
const abilityList = (v: unknown) => ABILITIES.filter(a => Array.isArray(v) && v.includes(a))
const levelList = (v: unknown) => [...new Set(Array.isArray(v) ? v.map(n => Math.floor(Number(n))).filter(n => n >= 1 && n <= 20) : [])].sort((a, b) => a - b)
const row20 = (v: unknown, hi: number) => Array.from({ length: 20 }, (_, i) => int(Array.isArray(v) ? v[i] : 0, 0, hi, 0))
const abilityScores = (v: unknown, lo: number, hi: number): Partial<Record<Ability, number>> | undefined => {
  if (!v || typeof v !== 'object') return undefined
  const out: Partial<Record<Ability, number>> = {}
  for (const a of ABILITIES) {
    const n = int((v as any)[a], lo, hi, 0)
    if (n) out[a] = n
  }
  return Object.keys(out).length ? out : undefined
}

const ECONOMIES = new Set<Economy>(['action', 'bonus', 'reaction', 'other'])
const CHOICE_KINDS = new Set<ChoiceKind>(['option', 'asi', 'feat', 'skill', 'expertise', 'spell', 'abilityBonus', 'proficiency'])
const FEAT_CATEGORIES: FeatCategory[] = ['origin', 'general', 'fighting-style', 'epic-boon']
const featCategory = (v: unknown) => FEAT_CATEGORIES.find(c => c === v)
const SIZES = ['Tiny', 'Small', 'Medium', 'Large']

// Ids handed out while cleaning one entry, so a copied feature or option can't
// share an id with another.
class Ids {
  private seen = new Set<string>()
  take(v: unknown, prefix: 'f' | 'o' | 'c'): string {
    let id = typeof v === 'string' && PART_ID.test(v) ? v : newPartId(prefix)
    while (this.seen.has(id)) id = newPartId(prefix)
    this.seen.add(id)
    return id
  }
}

function cleanGrant(g: any): Grant | null {
  const optLevel = (v: unknown) => { const n = int(v, 0, 20, 0); return n > 1 ? { minLevel: n } : {} }
  switch (g?.type) {
    case 'action': {
      const name = str(g.name, 80), summary = str(g.summary, 400), uses = str(g.uses, 60)
      return { type: 'action', economy: ECONOMIES.has(g.economy) ? g.economy : 'action', ...(name ? { name } : {}), ...(summary ? { summary } : {}), ...(uses ? { uses } : {}), ...optLevel(g.minLevel) }
    }
    case 'proficiency': return typeof g.value === 'string' && PROF_ID.test(g.value) ? { type: 'proficiency', value: g.value } : null
    case 'hpPerLevel': return { type: 'hpPerLevel', value: int(g.value, 1, 10, 1) }
    case 'hp': return { type: 'hp', value: int(g.value, 1, 200, 1) }
    case 'speed': return { type: 'speed', value: int(g.value, 5, 120, 5) }
    case 'castingAbility': return isAbility(g.ability) ? { type: 'castingAbility', ability: g.ability } : null
    case 'extraAttack': return { type: 'extraAttack', attacks: int(g.attacks, 2, 5, 2) }
    case 'halfProficiency': return { type: 'halfProficiency' }
    case 'spell': {
      if (typeof g.spell !== 'string' || !REF_ID.test(g.spell)) return null
      const note = str(g.note, 120)
      return { type: 'spell', spell: g.spell, ...optLevel(g.minLevel), ...(note ? { note } : {}) }
    }
    case 'ability': {
      const amount = int(g.amount, -4, 4, 0)
      return isAbility(g.ability) && amount ? { type: 'ability', ability: g.ability, amount } : null
    }
    case 'resource': {
      const name = str(g.name, 80), max = str(g.max, 80).replace(/[^\w{}:+\-*/ ().]/g, '')
      if (!name || !max) return null
      const unit = str(g.unit, 40), per = str(g.per, 40), note = str(g.note, 200)
      return { type: 'resource', name, max, ...(unit ? { unit } : {}), ...(per ? { per } : {}), ...(note ? { note } : {}), ...optLevel(g.minLevel) }
    }
  }
  return null
}

const cleanGrants = (v: unknown): Grant[] | undefined => {
  const out = (Array.isArray(v) ? v : []).slice(0, 30).map(cleanGrant).filter((g): g is Grant => g !== null)
  return out.length ? out : undefined
}

function cleanOption(o: any, ids: Ids): Option | null {
  const name = str(o?.name, 120)
  if (!name) return null
  const grants = cleanGrants(o?.grants)
  const level = int(o?.prereq?.level, 0, 20, 0)
  return { id: ids.take(o?.id, 'o'), name, desc: text(o?.desc, 8000), ...(grants ? { grants } : {}), ...(level > 1 ? { prereq: { level } } : {}) }
}

function cleanChoice(c: any, ids: Ids): Choice | null {
  if (!c || !CHOICE_KINDS.has(c.kind)) return null
  const kind = c.kind as ChoiceKind
  const out: Choice = { kind, pick: int(c.pick, 1, 20, 1) }
  if (kind === 'option' && typeof c.optionsFrom === 'string' && REF_ID.test(c.optionsFrom)) {
    // Another feature's list (the Fighter's Weapon Mastery).
    out.optionsFrom = c.optionsFrom
  } else if (kind === 'option') {
    out.options = (Array.isArray(c.options) ? c.options : []).slice(0, 100).map((o: any) => cleanOption(o, ids)).filter((o: Option | null): o is Option => o !== null)
    if (!out.options!.length) return null
  } else if (kind === 'skill' || kind === 'expertise') {
    const from = strs(c.from, s => /^[a-z-]{2,40}$/.test(s))
    if (from.length) out.from = from
  } else if (kind === 'proficiency') {
    const from = strs(c.from, s => PROF_ID.test(s))
    if (from.length) out.from = from
  } else if (kind === 'abilityBonus') {
    out.amount = int(c.amount, 1, 4, 1)
    const from = abilityList(c.from)
    if (from.length && from.length < 6) out.from = from
    if (int(c.max, 0, 30, 0) > 20) out.max = int(c.max, 21, 30, 30)
  } else if (kind === 'feat') {
    const category = featCategory(c.category)
    if (category) out.category = category
  } else if (kind === 'spell') {
    const from = strs(c.from, s => REF_ID.test(s))
    const f = c.filter && typeof c.filter === 'object' ? c.filter : {}
    const filter: NonNullable<Choice['filter']> = {}
    if (typeof f.class === 'string' && REF_ID.test(f.class)) filter.class = f.class
    if (f.level != null && f.level !== '') filter.level = int(f.level, 0, 9, 0)
    if (f.ritual) filter.ritual = true
    if (f.castable) filter.castable = true
    const school = strs(f.school, s => /^[a-z]{3,20}$/.test(s))
    if (school.length) filter.school = school
    if (from.length) out.from = from
    if (Object.keys(filter).length) out.filter = filter
    if (!from.length && !Object.keys(filter).length) return null
  }
  return out
}

function cleanNamedChoices(v: unknown, ids: Ids): NamedChoice[] | undefined {
  const out: NamedChoice[] = []
  for (const c of (Array.isArray(v) ? v : []).slice(0, 12)) {
    const clean = cleanChoice(c, ids)
    if (!clean) continue
    out.push({ ...clean, id: ids.take(c?.id, 'c'), name: str(c?.name, 80) || 'Choice' })
  }
  return out.length ? out : undefined
}

function cleanFeature(f: any, ids: Ids): Feature | null {
  const name = str(f?.name, 120)
  if (!name) return null
  const grants = cleanGrants(f?.grants)
  const choice = cleanChoice(f?.choice, ids)
  return { id: ids.take(f?.id, 'f'), name, desc: text(f?.desc, 20000), ...(grants ? { grants } : {}), ...(choice ? { choice } : {}) }
}

// The DM's features, at their levels, without the ones the class makes itself.
function cleanLeveledFeatures(def: any, ids: Ids, ownerId: string): { levels: Record<string, string[]>; features: Record<string, Feature> } {
  const list: { level: number; feature: Feature }[] = []
  for (const [lvl, fids] of Object.entries(def?.levels && typeof def.levels === 'object' ? def.levels : {})) {
    const level = int(lvl, 1, 20, 0)
    if (!level || !Array.isArray(fids)) continue
    for (const fid of fids) {
      if (typeof fid !== 'string' || fid.startsWith(autoPrefix(ownerId))) continue
      const f = cleanFeature(def.features?.[fid], ids)
      if (f) list.push({ level, feature: f })
    }
  }
  list.sort((a, b) => a.level - b.level)
  return featureMaps(list.slice(0, 200))
}

function cleanSpellcasting(sc: any, edition: HomebrewEdition): SpellcastingDef | undefined {
  const e24 = edition === '2024'
  if (!sc || typeof sc !== 'object') return undefined
  const progression = (['full', 'half', 'third', 'pact'] as const).find(p => p === sc.progression)
  if (!progression) return undefined
  const mode = (['known', 'prepared', 'spellbook'] as const).find(m => m === sc.mode) ?? 'known'
  const out: SpellcastingDef = { ability: isAbility(sc.ability) ? sc.ability : 'int', progression, mode }
  if (progression === 'half' && (e24 || sc.roundUp)) out.roundUp = true
  const cantrips = row20(sc.cantripsKnown, 12)
  if (cantrips.some(n => n > 0)) out.cantripsKnown = cantrips
  if (e24 || mode === 'known') out.spellsKnown = row20(sc.spellsKnown, 40)
  if (e24) {
    // How the class changes its spells: one each level, or on a long rest.
    if (out.cantripsKnown) out.cantripSwap = 'level'
    if (mode !== 'known') out.restSwap = mode === 'prepared' && sc.restSwap === 'one' ? 'one' : 'all'
  }
  if (progression === 'pact') out.pact = PACT_TABLE.map(p => ({ ...p }))
  else out.slots = slotTable(progression, !!out.roundUp)
  if (typeof sc.list === 'string' && REF_ID.test(sc.list)) out.list = sc.list
  return out
}

const cleanChoiceOf = (v: any, ok: (s: string) => boolean, withName: boolean) => {
  const pick = int(v?.pick, 0, 18, 0)
  const from = strs(v?.from, ok)
  if (!pick || !from.length) return undefined
  const name = withName ? str(v?.name, 60) : ''
  return { pick, from, ...(name ? { name } : {}) }
}
const isSkill = (s: string) => /^[a-z-]{2,40}$/.test(s)
const isProf = (s: string) => PROF_ID.test(s)

function cleanClass(c: any, id: string, ids: Ids, edition: HomebrewEdition): HomebrewClass {
  const name = str(c?.name, 80) || 'Unnamed class'
  const anyPrereq = (Array.isArray(c?.multiclass?.prereq?.any) ? c.multiclass.prereq.any : []).map((x: unknown) => abilityScores(x, 0, 30)).filter(Boolean).slice(0, 6)
  const allPrereq = abilityScores(c?.multiclass?.prereq?.all, 0, 30)
  const mcSkills = cleanChoiceOf(c?.multiclass?.skillChoice, isSkill, false)
  const mcTools = cleanChoiceOf(c?.multiclass?.toolChoice, isProf, true)
  const toolChoice = cleanChoiceOf(c?.toolChoice, isProf, true)
  const spellcasting = cleanSpellcasting(c?.spellcasting, edition)
  const counters: Record<string, number[]> = {}
  for (const [k, row] of Object.entries(c?.counters && typeof c.counters === 'object' ? c.counters : {}).slice(0, 12)) {
    if (COUNTER.test(k)) counters[k] = row20(row, 999)
  }
  const sl = c?.spellList
  const desc = text(c?.desc, 8000)
  const subclassDesc = text(c?.subclassDesc, 4000)
  const out: HomebrewClass = {
    id, name,
    hitDie: [6, 8, 10, 12].includes(Number(c?.hitDie)) ? Number(c.hitDie) : 8,
    subclassLevel: int(c?.subclassLevel, 0, 20, 3),
    subclassTitle: str(c?.subclassTitle, 60) || 'Subclass',
    savingThrows: abilityList(c?.savingThrows),
    proficiencies: strs(c?.proficiencies, isProf),
    skillChoice: cleanChoiceOf(c?.skillChoice, isSkill, false) ?? { pick: 0, from: [] },
    ...(toolChoice ? { toolChoice } : {}),
    multiclass: {
      prereq: { ...(anyPrereq.length ? { any: anyPrereq } : {}), ...(allPrereq ? { all: allPrereq } : {}) },
      proficiencies: strs(c?.multiclass?.proficiencies, isProf),
      ...(mcSkills ? { skillChoice: mcSkills } : {}),
      ...(mcTools ? { toolChoice: mcTools } : {}),
    },
    ...(spellcasting ? { spellcasting } : {}),
    ...(Object.keys(counters).length ? { counters } : {}),
    ...cleanLeveledFeatures(c, ids, id),
    ...(desc ? { desc } : {}),
    asiLevels: levelList(c?.asiLevels),
    subclassLevels: levelList(c?.subclassLevels),
    ...(subclassDesc ? { subclassDesc } : {}),
    ...(spellcasting && sl && typeof sl === 'object'
      ? { spellList: { classes: strs(sl.classes, s => REF_ID.test(s), 20), add: strs(sl.add, s => REF_ID.test(s), 1000), remove: strs(sl.remove, s => REF_ID.test(s), 1000) } }
      : {}),
  }
  return finishClass(out, edition)
}

function cleanSubclass(s: any, id: string, ids: Ids, edition: HomebrewEdition): HomebrewSubclass {
  const spells: SubclassSpell[] = (Array.isArray(s?.spells) ? s.spells : []).slice(0, 60)
    .filter((x: any) => typeof x?.spell === 'string' && REF_ID.test(x.spell))
    .map((x: any) => ({ classLevel: int(x.classLevel, 1, 20, 1), spell: x.spell, mode: x.mode === 'expanded' ? 'expanded' : 'always' }))
  const spellLists = strs(s?.spellLists, v => REF_ID.test(v), 10)
  const spellcasting = cleanSpellcasting(s?.spellcasting, edition)
  const desc = text(s?.desc, 8000)
  return {
    id, name: str(s?.name, 80) || 'Unnamed subclass',
    class: typeof s?.class === 'string' && REF_ID.test(s.class) ? s.class : '',
    ...cleanLeveledFeatures(s, ids, id),
    ...(spells.length ? { spells } : {}),
    ...(spellLists.length ? { spellLists } : {}),
    ...(spellcasting ? { spellcasting } : {}),
    ...(desc ? { desc } : {}),
  }
}

function cleanSpecies(s: any, id: string, ids: Ids): SpeciesDef {
  const parent = typeof s?.parent === 'string' && REF_ID.test(s.parent) && s.parent !== id ? s.parent : undefined
  const speed = int(s?.speed, 0, 120, 0)
  const size = SIZES.find(x => x === s?.size)
  const abilityBonuses = abilityScores(s?.abilityBonuses, -4, 4)
  const languages = strs(s?.languages, v => v.startsWith('language:') && PROF_ID.test(v), 20)
  const countsAs = strs(s?.countsAs, v => v.length <= 60, 6)
  const desc = text(s?.desc, 8000)
  return {
    id, name: str(s?.name, 80) || 'Unnamed species',
    ...(parent ? { parent } : {}),
    ...(countsAs.length ? { countsAs } : {}),
    ...(speed ? { speed } : parent ? {} : { speed: 30 }),
    ...(size ? { size } : parent ? {} : { size: 'Medium' }),
    ...(abilityBonuses ? { abilityBonuses } : {}),
    ...(languages.length ? { languages } : {}),
    features: (Array.isArray(s?.features) ? s.features : []).slice(0, 40).map((f: any) => cleanFeature(f, ids)).filter((f: Feature | null): f is Feature => f !== null),
    ...(desc ? { desc } : {}),
  }
}

function cleanBackground(b: any, id: string, ids: Ids, edition: HomebrewEdition): BackgroundDef {
  const choices = cleanNamedChoices(b?.choices, ids)
  const desc = text(b?.desc, 8000)
  const abilities = abilityList(b?.abilities)
  const feat = typeof b?.feat?.id === 'string' && REF_ID.test(b.feat.id)
    ? { id: b.feat.id as string, ...(typeof b.feat.option === 'string' && REF_ID.test(b.feat.option) ? { option: b.feat.option as string } : {}) }
    : undefined
  return {
    id, name: str(b?.name, 80) || 'Unnamed background',
    proficiencies: strs(b?.proficiencies, isProf, 30),
    ...(edition === '2024'
      ? { ...(abilities.length ? { abilities } : {}), ...(feat ? { feat } : {}) }
      : { feature: { name: str(b?.feature?.name, 120) || 'Feature', desc: text(b?.feature?.desc, 8000) } }),
    ...(choices ? { choices } : {}),
    ...(desc ? { desc } : {}),
  }
}

function cleanFeat(f: any, id: string, ids: Ids, edition: HomebrewEdition): FeatDef {
  const p = f?.prereq && typeof f.prereq === 'object' ? f.prereq : {}
  const prereq: NonNullable<FeatDef['prereq']> = {}
  const abilities = abilityScores(p.abilities, 0, 30)
  const anyAbilities = abilityScores(p.anyAbilities, 0, 30)
  const proficiency = strs(p.proficiency, isProf, 10)
  const species = strs(p.species, v => v.length <= 60, 10)
  const ptext = str(p.text, 300)
  const level = int(p.level, 0, 20, 0), feature = str(p.feature, 80)
  if (level > 1) prereq.level = level
  if (feature) prereq.feature = feature
  if (abilities) prereq.abilities = abilities
  if (anyAbilities) prereq.anyAbilities = anyAbilities
  if (proficiency.length) prereq.proficiency = proficiency
  if (p.spellcasting === true || p.spellcasting === 'class') prereq.spellcasting = p.spellcasting
  if (species.length) prereq.species = species
  if (ptext) prereq.text = ptext
  const grants = cleanGrants(f?.grants)
  const choices = cleanNamedChoices(f?.choices, ids)
  const summary = str(f?.summary, 300)
  return {
    id, name: str(f?.name, 80) || 'Unnamed feat', desc: text(f?.desc, 20000),
    ...(edition === '2024' ? { category: featCategory(f?.category) ?? 'general' } : {}),
    ...(summary ? { summary } : {}),
    ...(Object.keys(prereq).length ? { prereq } : {}),
    ...(grants ? { grants } : {}),
    ...(choices ? { choices } : {}),
    ...(f?.repeatable ? { repeatable: true } : {}),
  }
}

// An entry as the editor sent it, made safe to store and to load. `id` is the
// entry's final id (homebrewId for a new one).
export function cleanHomebrew(kind: HomebrewKind, raw: unknown, id: string, edition: HomebrewEdition = '2014'): HomebrewEntry {
  if (!ENTRY_ID.test(id)) throw new Error(`bad Home Brew id "${id}"`)
  const ids = new Ids()
  const r = raw as any
  switch (kind) {
    case 'class': return cleanClass(r, id, ids, edition)
    case 'subclass': return cleanSubclass(r, id, ids, edition)
    case 'species': return cleanSpecies(r, id, ids)
    case 'background': return cleanBackground(r, id, ids, edition)
    case 'feat': return cleanFeat(r, id, ids, edition)
  }
}

export const isHomebrewKind = (k: unknown): k is HomebrewKind => typeof k === 'string' && k in HOMEBREW_KINDS

// Which players' builds use an entry: the id appears in the build (class,
// species, background, subclass pick, or "feat:<id>").
export function usedBy(builds: { player: string; build: string }[], id: string): string[] {
  const quoted = `"${id}"`, feat = `"feat:${id}"`
  return [...new Set(builds.filter(b => b.build.includes(quoted) || b.build.includes(feat)).map(b => b.player))]
}
