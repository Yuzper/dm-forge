// path: shared/rules/engine.ts
// The rules engine: ruleset + packs + a build -> a character sheet, the choices
// still to make, anything that breaks the rules, and the action cheat sheet.
//
// Runs wherever the rules are needed — the player app (builder, cheat sheet) and
// DM Forge (reviewing builds) — on the same code, so both see the same result.
// Rules are ENFORCED (docs/player-portal-plan.md §8): the builder only offers
// legal options, and anything that slips past it shows up in `problems`.
import {
  ABILITIES, ABILITY_NAMES,
  type Ability, type Build, type BackgroundDef, type ChoiceKind, type ClassDef, type Economy, type FeatDef,
  type Feature, type Grant, type Option, type PackDef, type RulesetBundle, type RulesetDef, type SpeciesDef,
  type SpellDef, type SubclassDef, type Choice, type NamedChoice, type Source,
} from './types'

// ── Loading ──────────────────────────────────────────────────────────────────

export interface Rules {
  ruleset: RulesetDef
  classes: Map<string, ClassDef>
  subclasses: Map<string, SubclassDef>
  species: Map<string, SpeciesDef>
  backgrounds: Map<string, BackgroundDef>
  feats: Map<string, FeatDef>
  spells: Map<string, SpellDef>
  packs: { id: string; name: string; version: string }[]
  // Problems found in packs. A pack with problems is still loaded where it can
  // be, so one typo doesn't take every pack entry down with it.
  packProblems: string[]
  // Every book the packs name, whether it's on, and what it holds.
  sources: RulesSource[]
  // Entries left out because their book is off (or, for spells, the DM removed
  // them): id -> name and why, so a build that still uses one can say so.
  turnedOff: Map<string, { name: string; book: string; removed?: boolean }>
}

export interface RulesSource { id: string; name: string; on: boolean; counts: Record<string, number>; ids: string[] }

// Books that can't be switched off: the SRD every list is built on, and the
// campaign's own custom spells.
export const ALWAYS_ON_BOOKS = new Set(['SRD', 'CUSTOM'])

const byId = <T extends { id: string }>(list: T[] = []) => new Map(list.map(x => [x.id, x]))

// `sourcesOff`: book ids the DM turned off for this campaign (see PackDef).
// `removedSpells`: spell ids the DM took out of this campaign's list.
export function loadRules(base: RulesetBundle, packs: PackDef[] = [], opts: { sourcesOff?: string[]; removedSpells?: string[] } = {}): Rules {
  const off = new Set((opts.sourcesOff ?? []).filter(id => !ALWAYS_ON_BOOKS.has(id)))
  const removed = new Set(opts.removedSpells ?? [])
  const rules: Rules = {
    // A copy: packs may name extra proficiencies (a gaming set the SRD lacks).
    ruleset: { ...base.ruleset, proficiencyNames: { ...base.ruleset.proficiencyNames } },
    classes: byId(base.classes),
    subclasses: byId(base.subclasses),
    species: byId(base.species),
    backgrounds: byId(base.backgrounds),
    feats: byId(base.feats),
    spells: byId(base.spells),
    packs: [],
    packProblems: [],
    sources: [],
    turnedOff: new Map(),
  }
  const books = new Map<string, RulesSource>()
  for (const pack of packs) {
    const problems = validatePack(pack, rules)
    rules.packProblems.push(...problems.map(p => `${pack.name || pack.id}: ${p}`))
    if (problems.some(p => p.startsWith('!'))) continue // structural: skip the pack
    rules.packs.push({ id: pack.id, name: pack.name, version: pack.version })
    for (const [id, name] of Object.entries(pack.sources ?? {})) {
      if (!books.has(id)) books.set(id, { id, name: typeof name === 'string' ? name : id, on: !off.has(id), counts: {}, ids: [] })
    }
    const add = <T extends { id: string; name: string; source?: Source }>(target: Map<string, T>, list: T[] = [], kind: string) => {
      for (const x of list) {
        if (target.has(x.id)) continue
        const ids = sourceIds(x.source)
        for (const id of ids) {
          const book = books.get(id)
          if (book) { book.counts[kind] = (book.counts[kind] ?? 0) + 1; book.ids.push(x.id) }
        }
        // Left out only when every book it's printed in is off.
        if (ids.length && ids.every(id => off.has(id))) {
          rules.turnedOff.set(x.id, { name: x.name, book: ids.map(id => books.get(id)?.name ?? id).join(' and ') })
          continue
        }
        if (kind === 'spells' && removed.has(x.id)) {
          rules.turnedOff.set(x.id, { name: x.name, book: '', removed: true })
          continue
        }
        target.set(x.id, x)
      }
    }
    add(rules.classes, pack.classes, 'classes')
    add(rules.subclasses, pack.subclasses, 'subclasses')
    add(rules.species, pack.species, 'species')
    add(rules.backgrounds, pack.backgrounds, 'backgrounds')
    add(rules.feats, pack.feats, 'feats')
    add(rules.spells, pack.spells, 'spells')
    for (const [id, name] of Object.entries(pack.proficiencyNames ?? {})) {
      if (typeof name === 'string' && !rules.ruleset.proficiencyNames[id]) rules.ruleset.proficiencyNames[id] = name
    }
  }
  rules.sources = [...books.values()]
  return rules
}

const CHOICE_KINDS = new Set<ChoiceKind>(['option', 'asi', 'skill', 'expertise', 'spell', 'abilityBonus', 'proficiency'])
const GRANT_TYPES = new Set<string>(['action', 'proficiency', 'hpPerLevel', 'extraAttack', 'halfProficiency', 'spell', 'ability', 'resource'])

// What a DM-written pack must get right. Problems starting with "!" make the
// whole pack unusable; the rest only affect the entry they name.
export function validatePack(pack: PackDef, rules: Pick<Rules, 'ruleset' | 'classes' | 'subclasses' | 'species' | 'spells' | 'feats' | 'backgrounds'> & { turnedOff?: Rules['turnedOff'] }): string[] {
  const out: string[] = []
  if (!pack || typeof pack !== 'object') return ['! not a pack object']
  if (!pack.id || !/^[a-z0-9-]+$/.test(pack.id)) out.push('! "id" must be lowercase letters, digits and dashes')
  if (pack.extends !== rules.ruleset.id) out.push(`! "extends" is "${pack.extends}", but the campaign uses "${rules.ruleset.id}"`)
  if (out.length) return out
  // Where "optionsFrom" looks: what's loaded so far plus this pack's own
  // entries, which loadRules only adds after checking the pack (a subclass
  // borrowing its own earlier feature's options was flagged as unknown).
  // Built once, on the first borrow; earlier entries win, as in loadRules.
  let borrowable: Pick<Rules, 'classes' | 'subclasses' | 'species' | 'feats'> | null = null
  const withOwn = <T extends { id: string }>(loaded: Map<string, T>, own: T[] | undefined, ok: (x: T) => boolean) => {
    const m = new Map(loaded)
    for (const x of own ?? []) if (x && typeof x.id === 'string' && ok(x) && !m.has(x.id)) m.set(x.id, x)
    return m
  }
  const lookup = () => borrowable ??= {
    classes: withOwn(rules.classes, pack.classes, c => !!c.features && typeof c.features === 'object'),
    subclasses: withOwn(rules.subclasses, pack.subclasses, s => !!s.features && typeof s.features === 'object'),
    species: withOwn(rules.species, pack.species, s => Array.isArray(s.features)),
    feats: withOwn(rules.feats, pack.feats, () => true),
  }
  const ns = `${pack.id}:`
  const ownIds = new Set<string>()
  const checkId = (kind: string, id: unknown) => {
    if (typeof id !== 'string' || !id.startsWith(ns)) { out.push(`${kind} "${String(id)}": ids must start with "${ns}"`); return false }
    if (ownIds.has(id)) out.push(`${kind} "${id}" is defined twice`)
    ownIds.add(id)
    return true
  }
  const needText = (kind: string, id: string, name: unknown, desc: unknown) => {
    if (typeof name !== 'string' || !name.trim()) out.push(`${kind} "${id}" has no name`)
    if (typeof desc !== 'string') out.push(`${kind} "${id}" has no desc (use "" while you're still typing it in)`)
  }
  // A spell whose book is off still exists (a domain list can name it).
  const spellKnown = (id: string) => rules.spells.has(id) || !!rules.turnedOff?.has(id) || (pack.spells ?? []).some(s => s.id === id)
  const checkGrants = (where: string, grants: Grant[] | undefined) => {
    for (const g of grants ?? []) {
      if (!GRANT_TYPES.has(g?.type)) out.push(`${where}: unknown grant type "${String(g?.type)}"`)
      else if (g.type === 'ability' && (!ABILITIES.includes(g.ability) || typeof g.amount !== 'number')) out.push(`${where}: an ability grant needs "ability" (str…cha) and "amount"`)
      else if (g.type === 'spell' && !spellKnown(g.spell)) out.push(`${where}: unknown spell "${g.spell}"`)
      else if (g.type === 'resource' && (typeof g.name !== 'string' || !g.name || typeof g.max !== 'string' || !g.max)) out.push(`${where}: a resource grant needs "name" and "max"`)
    }
  }
  const checkChoice = (where: string, c: Choice | undefined) => {
    if (!c) return
    if (!CHOICE_KINDS.has(c.kind)) out.push(`${where}: unknown choice kind "${c.kind}"`)
    if (typeof c.pick !== 'number' && !c.pickFromCounter) out.push(`${where}: choice needs "pick"`)
    if (c.kind === 'option' && !(c.options?.length) && !c.optionsFrom) out.push(`${where}: an option choice needs "options" (or "optionsFrom")`)
    if (c.optionsFrom && !choiceOptions(lookup(), c).length) out.push(`${where}: "optionsFrom" names "${c.optionsFrom}", which isn't a feature with options`)
    for (const o of c.options ?? []) {
      needText('option', `${where} › ${o.id}`, o.name, o.desc)
      checkGrants(`${where} › ${o.name}`, o.grants)
      checkChoice(`${where} › ${o.name}`, o.choice)
      checkNamed(`${where} › ${o.name}`, o.choices)
    }
    if (c.kind === 'spell') for (const s of c.from ?? []) if (!spellKnown(s)) out.push(`${where}: unknown spell "${s}"`)
  }
  function checkNamed(where: string, list: NamedChoice[] | undefined) {
    const seen = new Set<string>()
    for (const c of list ?? []) {
      if (typeof c.id !== 'string' || !c.id) out.push(`${where}: each of "choices" needs an "id"`)
      else if (seen.has(c.id)) out.push(`${where}: choice id "${c.id}" is used twice`)
      seen.add(c.id)
      checkChoice(`${where} › ${c.name ?? c.id}`, c)
    }
  }
  const checkFeatures = (owner: string, levels: Record<string, string[]> | undefined, features: Record<string, Feature> | undefined) => {
    for (const [lvl, ids] of Object.entries(levels ?? {})) {
      if (!(Number(lvl) >= 1 && Number(lvl) <= 20)) out.push(`${owner}: level "${lvl}" isn't 1–20`)
      for (const id of ids) if (!features?.[id]) out.push(`${owner}: level ${lvl} lists "${id}", which isn't in "features"`)
    }
    for (const [key, f] of Object.entries(features ?? {})) {
      if (f.id !== key) out.push(`${owner}: feature key "${key}" doesn't match its id "${f.id}"`)
      needText('feature', f.id, f.name, f.desc)
      checkGrants(`${owner} › ${f.name}`, f.grants)
      checkChoice(`${owner} › ${f.name}`, f.choice)
    }
  }

  for (const c of pack.classes ?? []) {
    if (!checkId('class', c.id)) continue
    needText('class', c.id, c.name, '')
    if (!(c.hitDie > 0)) out.push(`class "${c.id}" needs a hitDie`)
    checkFeatures(c.name, c.levels, c.features)
  }
  for (const s of pack.subclasses ?? []) {
    if (!checkId('subclass', s.id)) continue
    needText('subclass', s.id, s.name, '')
    if (!rules.classes.has(s.class) && !(pack.classes ?? []).some(c => c.id === s.class)) out.push(`subclass "${s.id}": unknown class "${s.class}"`)
    checkFeatures(s.name, s.levels, s.features)
    for (const sp of s.spells ?? []) if (!spellKnown(sp.spell)) out.push(`subclass "${s.id}": unknown spell "${sp.spell}"`)
    const classKnown = (id: string) => rules.classes.has(id) || (pack.classes ?? []).some(c => c.id === id)
    for (const id of [...(s.spellLists ?? []), ...(s.spellcasting?.list ? [s.spellcasting.list] : [])]) {
      if (!classKnown(id)) out.push(`subclass "${s.id}": unknown spell list "${id}"`)
    }
    const owner = rules.classes.get(s.class) ?? (pack.classes ?? []).find(c => c.id === s.class)
    if (s.spellcasting && owner?.spellcasting) out.push(`subclass "${s.id}": ${owner.name} already has spellcasting; give the subclass spells or spellLists instead`)
  }
  for (const s of pack.species ?? []) {
    if (!checkId('species', s.id)) continue
    needText('species', s.id, s.name, '')
    if (s.parent && !rules.species.has(s.parent) && !(pack.species ?? []).some(x => x.id === s.parent)) out.push(`species "${s.id}": unknown parent "${s.parent}"`)
    for (const f of s.features ?? []) { needText('trait', `${s.id} › ${f.id}`, f.name, f.desc); checkChoice(`${s.name} › ${f.name}`, f.choice) }
  }
  for (const b of pack.backgrounds ?? []) {
    if (!checkId('background', b.id)) continue
    needText('background', b.id, b.name, '')
    if (!b.feature) out.push(`background "${b.id}" needs a feature`)
    checkNamed(`background ${b.name}`, b.choices)
  }
  for (const f of pack.feats ?? []) {
    if (!checkId('feat', f.id)) continue
    needText('feat', f.id, f.name, f.desc)
    checkGrants(`feat ${f.name}`, f.grants)
    checkChoice(`feat ${f.name}`, f.choice)
    checkNamed(`feat ${f.name}`, f.choices)
    for (const a of [...Object.keys(f.prereq?.abilities ?? {}), ...Object.keys(f.prereq?.anyAbilities ?? {})]) {
      if (!ABILITIES.includes(a as Ability)) out.push(`feat "${f.id}": "${a}" isn't an ability (str…cha)`)
    }
  }
  for (const s of pack.spells ?? []) {
    if (!checkId('spell', s.id)) continue
    needText('spell', s.id, s.name, s.desc)
    if (!(s.level >= 0 && s.level <= 9)) out.push(`spell "${s.id}": level must be 0–9`)
  }
  // Books: every "source" must be one the pack names, so the DM can switch it.
  const books = pack.sources ?? {}
  const tagged: [string, { id: string; source?: Source }[] | undefined][] = [
    ['class', pack.classes], ['subclass', pack.subclasses], ['species', pack.species],
    ['background', pack.backgrounds], ['feat', pack.feats], ['spell', pack.spells],
  ]
  for (const [kind, list] of tagged) {
    for (const x of list ?? []) {
      if (x?.source == null) continue
      if (typeof x.source !== 'string' && !(Array.isArray(x.source) && x.source.length && x.source.every(s => typeof s === 'string'))) {
        out.push(`${kind} "${x.id}": "source" must be a book id or a list of them`)
        continue
      }
      for (const id of sourceIds(x.source)) {
        if (typeof books[id] !== 'string') out.push(`${kind} "${x.id}": book "${id}" isn't listed in the pack's "sources"`)
      }
    }
  }
  return out
}

// ── Resolving a build ────────────────────────────────────────────────────────

export interface HeldItem {
  name: string
  properties: { name: string; desc: string; economy?: Economy }[]
}

// `disabled`: shown but can't be picked, and why ("Needs Strength 13").
export interface ChoiceOption { id: string; name: string; desc?: string; disabled?: string }

export interface PendingChoice {
  scope: 'level' | 'species' | 'background'
  level?: number                 // character level, for scope 'level'
  key: string                    // where the answer is stored
  title: string
  kind: ChoiceKind | 'subclass'
  pick: number
  options: ChoiceOption[]        // legal options only
  selected: string[]
  source: string
  // Skill and proficiency choices: everything the choice draws from, before
  // taking out what you already have. `options` is narrowed by the choices
  // resolved before this one, so the builder uses this to merge several
  // language (or skill) choices into one list and share the picks out.
  pool?: string[]
}

export interface ResolvedFeature {
  id: string
  name: string
  desc: string
  source: string
  chosen?: string[]
  // What was picked, with its rules text (invocations, fighting styles…), so a
  // feature can show what each pick does. Spells carry their id instead.
  chosenDetails?: { id: string; name: string; desc: string }[]
  // Only feeds the sheet's numbers and lists (Ability Score Improvement,
  // Spellcasting, proficiencies); nothing to use in play.
  sheetOnly?: boolean
}

// Where an ability score comes from: the roll, then each bonus.
export interface AbilityPart { label: string; value: number }

export interface SpellRef { id: string; name: string; level: number; castingTime: string }
// Something the character spends and gets back on a rest: Rage, sorcery
// points, Lay on Hands. Spell slots are separate (Sheet.slots, Sheet.pact).
export interface SheetResource {
  name: string
  amount: string        // "3", "35 hit points", "unlimited"
  per?: string          // "long rest", "short rest"
  note?: string
  source: string
}
export interface CheatEntry { name: string; summary: string; uses?: string; source: string }

export interface SpellcastingInfo {
  classId: string
  className: string
  ability: Ability
  mode: 'known' | 'prepared' | 'spellbook'
  saveDc: number
  attackBonus: number
  cantripsAllowed: number
  // Spells known, prepared (cleric) or written in the spellbook (wizard).
  spellsAllowed: number | null
  // How spellsAllowed is worked out, for the picker ("Wisdom modifier (+3) +
  // cleric level (5)"). Absent where it's a straight table lookup.
  spellsFormula?: string
  // A limit on which spells, for the picker ("Spells of 1st level or higher
  // must be abjuration or evocation, except 1 that can be from any school.").
  spellsNote?: string
  // Wizard only: how many spellbook spells can be prepared at once, and why.
  preparedAllowed?: number
  preparedFormula?: string
  // Wizard only: places in spellsAllowed the DM added for copied spells. The
  // book counts as full once the rest are filled; these may stay empty.
  spellbookExtra?: number
  maxSpellLevel: number
  options: { cantrips: SpellRef[]; spells: SpellRef[] }
  // Spells on this class's list that a feature already gives you (Pact of the
  // Tome, a racial cantrip). Not counted against the limits; the picker shows
  // them ticked and locked, with where they came from.
  fromFeatures: { cantrips: FeatureSpellRef[]; spells: FeatureSpellRef[] }
}
export interface FeatureSpellRef extends SpellRef { source: string }

export interface Sheet {
  level: number
  classLevels: { id: string; name: string; level: number; subclass?: { id: string; name: string } }[]
  species: { id: string; name: string } | null
  background: { id: string; name: string } | null
  profBonus: number
  abilities: Record<Ability, { base: number; score: number; mod: number; parts: AbilityPart[]; capped: boolean }>
  hpMax: number
  hitDice: string
  speed: number | null
  savingThrows: Record<Ability, { proficient: boolean; bonus: number }>
  skills: { id: string; name: string; ability: Ability; proficiency: 'none' | 'half' | 'proficient' | 'expertise'; bonus: number }[]
  proficiencies: { armor: string[]; weapons: string[]; tools: string[]; languages: string[] }
  features: ResolvedFeature[]
  spellcasting: SpellcastingInfo[]
  slots: number[]
  pact: { count: number; level: number } | null
  // Rages, sorcery points, ki, Channel Divinity, Lay on Hands… at the current level.
  resources: SheetResource[]
  // For a wizard `spells` is the whole spellbook, `spellbook` is set, and
  // `prepared` is the part prepared today (absent until some are picked).
  spells: { source: string; cantrips: SpellRef[]; spells: SpellRef[]; always: SpellRef[]; spellbook?: boolean; prepared?: SpellRef[] }[]
  cheat: {
    attacks: number
    action: CheatEntry[]
    bonus: CheatEntry[]
    reaction: CheatEntry[]
    other: CheatEntry[]
    bonusSpells: SpellRef[]
    reactionSpells: SpellRef[]
  }
  choices: PendingChoice[]
  // Proficiencies the species and background give outright (Elf: Common,
  // Elvish, Perception; Acolyte: Insight, Religion), with where each is from.
  originProficiencies: { id: string; source: string; via?: string }[]
  problems: string[]
  complete: boolean
  // Level by level: what each level gave and asked for (the builder's timeline).
  timeline: TimelineLevel[]
}

export interface TimelineLevel {
  level: number
  classId: string
  className: string
  classLevel: number
  hpGained: number
  gained: ResolvedFeature[]
  choices: PendingChoice[]
  // The spell level this class level first lets the character learn and cast
  // (1 for a new caster, 3 for a wizard's 5th level). Absent when none.
  newSpellLevel?: number
}

const mod = (score: number) => Math.floor((score - 10) / 2)
const local = (id: string) => id.slice(id.indexOf(':') + 1)
const spellRef = (s: SpellDef): SpellRef => ({ id: s.id, name: s.name, level: s.level, castingTime: s.castingTime })

// Average hit points per level after the first (PHB: half the die, rounded up).
export const averageHp = (die: number) => Math.floor(die / 2) + 1

export interface ResolveOptions {
  partyLevel?: number | null
  items?: HeldItem[]
  // Spellbook places the DM allows on top of 6 + 2 per wizard level (spells
  // copied from scrolls or other books). Room to fill, not required.
  spellbookExtra?: number
}

export function resolve(build: Build, rules: Rules, opts: ResolveOptions = {}): Sheet {
  const problems: string[] = []
  // A missing entry whose book the DM turned off says so; anything else is
  // described by `otherwise`.
  const gone = (id: string, otherwise: string) => {
    const o = rules.turnedOff.get(id)
    if (!o) return otherwise
    return o.removed ? `${o.name} isn't used in this campaign (your DM took it out)` : `${o.name} is from ${o.book}, which your DM has turned off for this campaign`
  }
  const choices: PendingChoice[] = []
  const features: ResolvedFeature[] = []
  const grantsFrom: { grant: Grant; source: string; classId?: string; feature: string }[] = []
  const proficient = new Set<string>()        // proficiency ids: skill:x, armor:x…
  const expertise = new Set<string>()          // skill ids
  const known = new Map<string, string>()      // spell id -> the feature or trait it came from
  const chosenOptions = new Set<string>()      // option ids picked anywhere (prerequisites, no repeats)
  const replaced = new Set<string>()
  // Spells picked on a class list. A feature's spell choice still offers them,
  // marked: the feature wins, and the class pick becomes the one to replace
  // (the class picker shows the feature's spell ticked and locked). Leftover
  // picks for a class that no longer casts don't count.
  const classPicked = new Set(Object.values(dropUnusedSpells(build, rules).spells ?? {}).flatMap(p => [...(p?.cantrips ?? []), ...(p?.spells ?? [])]))
  const R = rules.ruleset

  // ── Ability scores as rolled ──
  const base = {} as Record<Ability, number>
  for (const a of ABILITIES) {
    const v = Number(build.abilities?.[a])
    base[a] = Number.isFinite(v) ? v : 10
    if (!(Number.isInteger(v) && v >= 3 && v <= 18)) problems.push(`${ABILITY_NAMES[a]} ${build.abilities?.[a]} isn't a rolled score (3–18).`)
  }
  const bonus: Record<Ability, number> = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }
  // Each bonus with where it came from, so the sheet can show how a score adds up.
  const bonusParts: Record<Ability, AbilityPart[]> = { str: [], dex: [], con: [], int: [], wis: [], cha: [] }
  const addBonus = (a: Ability, n: number, label: string) => {
    if (!ABILITIES.includes(a) || !n) return
    bonus[a] += n
    const same = bonusParts[a].find(p => p.label === label)
    if (same) same.value += n
    else bonusParts[a].push({ label, value: n })
  }

  // A picked id as a person would say it: "Dexterity", "Stealth", "Sylvan", "Mage Hand".
  const optionName = (c: Choice | undefined, id: string) => {
    const opt = choiceOptions(rules, c).find(o => o.id === id)
    if (opt) return opt.name
    if (id.startsWith('feat:')) return rules.feats.get(id.slice(5))?.name ?? id
    if ((ABILITIES as string[]).includes(id)) return ABILITY_NAMES[id as Ability]
    const skill = R.skills.find(s => s.id === id)
    if (skill) return skill.name
    if (R.proficiencyNames[id]) return R.proficiencyNames[id]
    const spell = rules.spells.get(id)
    if (spell) return spell.name
    return nameOf(rules, id)
  }

  // Turn a feature's choice into a pending choice with its legal options, and
  // apply what was picked. `stored` is where the build keeps the answer;
  // `storeOf` finds the answers to choices nested in a picked option.
  // `bonusLabel` names ability bonuses in the score breakdown, `spellFrom` where
  // a learned spell came from; both default to the feature's own name.
  type ChoiceCtx = {
    level?: number; classId?: string; classLevel?: number; pick?: number
    storeOf?: (key: string) => string[] | undefined
    bonusLabel?: string; spellFrom?: string
  }
  const handleChoice = (
    f: Feature, choice: Choice, scope: PendingChoice['scope'], key: string, stored: string[] | undefined,
    source: string, ctx: ChoiceCtx,
  ) => {
    const pick = ctx.pick ?? choice.pick
    const selected = (stored ?? []).filter(s => typeof s === 'string')
    // Nothing is offered twice: an option, skill or spell you already have from
    // an earlier level (or another feature) isn't on the list again.
    let options: ChoiceOption[] = []
    let pool: string[] | undefined
    if (choice.kind === 'option') {
      options = optionsOf(choice, ctx)
        .filter(o => optionAllowed(o, ctx.classLevel ?? 0) && !chosenOptions.has(o.id))
        .map(o => ({ id: o.id, name: o.name, desc: o.desc }))
    } else if (choice.kind === 'skill') {
      pool = choice.from?.length ? choice.from : R.skills.map(s => s.id)
      options = pool.filter(id => !hasProf(`skill:${id}`))
        .map(id => ({ id, name: R.skills.find(s => s.id === id)?.name ?? id }))
    } else if (choice.kind === 'expertise') {
      const pool = choice.from?.length ? choice.from : R.skills.map(s => s.id)
      options = pool.filter(id => hasProf(`skill:${id}`) && !expertise.has(id))
        .map(id => ({ id, name: R.skills.find(s => s.id === id)?.name ?? id }))
    } else if (choice.kind === 'spell') {
      const flt = choice.filter ?? {}
      const cap = flt.castable ? maxSpellLevelAt(ctx.classId ? rules.classes.get(ctx.classId) : undefined, ctx.classLevel ?? 1, ctx.classId ? subclassOf.get(ctx.classId) : undefined) : null
      const schools = flt.school?.length ? new Set(flt.school.map(s => s.toLowerCase())) : null
      const pool = choice.from?.length
        ? choice.from.map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s)
        : [...rules.spells.values()].filter(s =>
            (!flt.class || s.classes.includes(flt.class)) &&
            (flt.level == null || s.level === flt.level) &&
            (!flt.levels?.length || flt.levels.includes(s.level)) &&
            (!flt.ritual || s.ritual) &&
            (!schools || schools.has(s.school.toLowerCase())) &&
            (cap == null || s.level <= cap))
      options = pool.filter(s => !known.has(s.id))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
        .map(s => ({
          id: s.id, name: s.name,
          desc: (s.level === 0 ? 'Cantrip' : `Level ${s.level}`) + (classPicked.has(s.id) ? ' · already one of your class spells (swap that one out)' : ''),
        }))
    } else if (choice.kind === 'abilityBonus') {
      options = (choice.from?.length ? choice.from : ABILITIES).map(a => ({ id: a, name: ABILITY_NAMES[a as Ability] ?? a }))
    } else if (choice.kind === 'proficiency') {
      pool = choice.from?.length ? choice.from : R.languages.map(l => `language:${l.id}`)
      options = pool.filter(id => !hasProf(id))
        .map(id => ({ id, name: R.proficiencyNames[id] ?? local(id) }))
    } else if (choice.kind === 'asi') {
      options = [
        ...ABILITIES.map(a => ({ id: a, name: ABILITY_NAMES[a] })),
        ...[...rules.feats.values()].map(ft => ({
          id: `feat:${ft.id}`, name: `Feat: ${ft.name}`, desc: featPrereqText(ft, rules) || undefined,
          disabled: featsTaken.has(ft.id) && !ft.repeatable ? 'You already have it' : featBlocked(ft) ?? undefined,
        })),
      ]
    }

    const title = choice.kind === 'asi' ? 'Ability Score Improvement' : f.name
    choices.push({ scope, level: ctx.level, key, title, kind: choice.kind, pick: choice.kind === 'asi' ? 2 : pick, options, selected, source, ...(pool ? { pool } : {}) })

    // Apply and check.
    const legal = new Set(options.map(o => o.id))
    const where = ctx.level ? `Level ${ctx.level}, ${title}` : `${source}, ${title}`
    if (choice.kind === 'asi') {
      const feat = selected.find(s => s.startsWith('feat:'))
      if (feat) {
        const ft = rules.feats.get(feat.slice(5))
        if (!ft) problems.push(`${where}: ${gone(feat.slice(5), 'unknown feat')}.`)
        else if (selected.length > 1) problems.push(`${where}: a feat replaces the whole ability score increase.`)
        else {
          if (featsTaken.has(ft.id) && !ft.repeatable) problems.push(`${where}: you already took ${ft.name} at an earlier level.`)
          const blocked = featBlocked(ft)
          if (blocked) problems.push(`${where}: ${ft.name} — ${blocked.charAt(0).toLowerCase()}${blocked.slice(1)}.`)
          featsTaken.add(ft.id)
          const source = `Feat: ${ft.name}`
          const rf: ResolvedFeature = { id: ft.id, name: ft.name, desc: ft.desc.trim() ? ft.desc : ft.summary ?? '', source: `Feat (level ${ctx.level})` }
          features.push(rf)
          takeGrants(ft.grants, source, ctx.classId, ft.id, ft.name)
          const featCtx = { ...ctx, pick: undefined, bonusLabel: source, spellFrom: ft.name }
          const chosen: string[] = []
          const ask = (c: Choice, title: string, k: string) => {
            const stored = ctx.storeOf?.(k) ?? build.levels[(ctx.level ?? 1) - 1]?.choices?.[k]
            handleChoice({ id: ft.id, name: title, desc: ft.desc }, c, scope, k, stored, source, featCtx)
            for (const id of (stored ?? []).filter(s => typeof s === 'string')) chosen.push(optionName(c, id))
          }
          if (ft.choice) ask(ft.choice, ft.name, `${key}:feat`)
          for (const c of ft.choices ?? []) ask(c, `${ft.name}: ${c.name}`, `${key}:feat:${c.id}`)
          if (chosen.length) rf.chosen = chosen
        }
      } else {
        if (selected.length > 2) problems.push(`${where}: pick two +1s, or the same ability twice for +2.`)
        for (const a of selected) {
          if (!ABILITIES.includes(a as Ability)) problems.push(`${where}: "${a}" isn't an ability.`)
          else addBonus(a as Ability, 1, ctx.level ? `Ability Score Improvement (level ${ctx.level})` : 'Ability Score Improvement')
        }
      }
      return
    }
    if (selected.length > pick) problems.push(`${where}: pick ${pick}, not ${selected.length}.`)
    if (new Set(selected).size !== selected.length) problems.push(`${where}: the same option is picked twice.`)
    for (const s of selected) {
      if (legal.has(s)) continue
      const name = optionName(choice, s)
      if (choice.kind === 'option' && chosenOptions.has(s)) problems.push(`${where}: you already have ${name} from an earlier level.`)
      else if (choice.kind === 'spell' && known.has(s)) problems.push(`${where}: you already know ${name} (${known.get(s)}).`)
      else if ((choice.kind === 'skill' && proficient.has(`skill:${s}`)) || (choice.kind === 'proficiency' && proficient.has(s))) {
        problems.push(`${where}: you're already proficient in ${name}.`)
      } else if (choice.kind === 'expertise' && expertise.has(s)) problems.push(`${where}: you already have expertise in ${name}.`)
      else problems.push(`${where}: "${name}" isn't an allowed choice here.`)
    }
    const bonusLabel = ctx.bonusLabel ?? (source === f.name || source.endsWith(f.name) ? source : `${source} · ${f.name}`)
    for (const s of selected) {
      if (choice.kind === 'skill') proficient.add(`skill:${s}`)
      else if (choice.kind === 'expertise') expertise.add(s)
      else if (choice.kind === 'proficiency') proficient.add(s)
      else if (choice.kind === 'abilityBonus') addBonus(s as Ability, choice.amount ?? 1, bonusLabel)
      else if (choice.kind === 'spell') { if (!known.has(s)) known.set(s, ctx.spellFrom ?? f.name) }
      else if (choice.kind === 'option') {
        chosenOptions.add(s)
        const opt = choiceOptions(rules, choice).find(o => o.id === s)
        if (!opt) continue
        takeGrants(opt.grants, source, ctx.classId, opt.id, ctx.spellFrom ?? opt.name, bonusLabel)
        // Picking this option asks for more (Pact of the Tome: three cantrips;
        // Magic Initiate's Bard list: two cantrips and a 1st-level spell).
        const next = { ...ctx, pick: undefined }
        if (opt.choice) {
          handleChoice({ id: opt.id, name: opt.name, desc: opt.desc }, opt.choice, scope, opt.id, ctx.storeOf?.(opt.id), source, next)
        }
        for (const c of opt.choices ?? []) {
          const k = `${opt.id}:${c.id}`
          handleChoice({ id: opt.id, name: `${opt.name}: ${c.name}`, desc: opt.desc }, c, scope, k, ctx.storeOf?.(k), source, next)
        }
      }
    }
  }

  // A feature's, option's or feat's fixed grants: kept for the totals, and the
  // ones that matter right away (known spells, ability increases) applied now.
  function takeGrants(grants: Grant[] | undefined, source: string, classId: string | undefined, feature: string, spellFrom: string, abilityLabel = source) {
    for (const g of grants ?? []) {
      grantsFrom.push({ grant: g, source, classId, feature })
      noteSpell(g, spellFrom)
      if (g.type === 'ability') addBonus(g.ability, g.amount, abilityLabel)
    }
  }

  // A choice's options; borrowed ones (optionsFrom) are narrowed to those
  // without prerequisites for someone not of the class that owns them.
  function optionsOf(choice: Choice, ctx: ChoiceCtx): Option[] {
    const all = choiceOptions(rules, choice)
    if (!choice.optionsFrom || choice.options?.length) return all
    const owner = featureOwner(rules, choice.optionsFrom)
    return owner && owner === ctx.classId ? all : all.filter(o => !o.prereq)
  }

  // ── Feats ──
  const featsTaken = new Set<string>()
  // The character's species, its parent, their names and sizes, lowercased,
  // for species prerequisites ("dnd2014:dwarf", "wood elf", "size:small").
  const speciesTags = new Set<string>()
  const hasProf = (p: string): boolean =>
    proficient.has(p) || grantsFrom.some(g => g.grant.type === 'proficiency' && g.grant.value === p) ||
    (/^armor:(light|medium|heavy)$/.test(p) && hasProf('armor:all'))
  // "The ability to cast at least one spell": a spell from a trait or feature,
  // or a class level that already has cantrips, slots or pact magic.
  const canCast = (classOnly = false) => (!classOnly && known.size > 0) || [...classLevel].some(([cid, n]) => {
    const sc = rules.classes.get(cid)?.spellcasting ?? subclassOf.get(cid)?.spellcasting
    return !!sc && ((sc.cantripsKnown?.[n - 1] ?? 0) > 0 || !!sc.slots?.[n - 1]?.some(x => x > 0) || (sc.pact?.[n - 1]?.count ?? 0) > 0)
  })
  // Why this feat can't be taken right now, or null.
  const featBlocked = (ft: FeatDef): string | null => {
    const p = ft.prereq
    if (!p) return null
    const score = (a: string) => base[a as Ability] + bonus[a as Ability]
    const missing = Object.entries(p.abilities ?? {}).filter(([a, min]) => score(a) < (min ?? 0))
    if (missing.length) return `Needs ${missing.map(([a, min]) => `${ABILITY_NAMES[a as Ability]} ${min}`).join(' and ')}`
    const any = Object.entries(p.anyAbilities ?? {})
    if (any.length && !any.some(([a, min]) => score(a) >= (min ?? 0))) return `Needs ${eitherAbility(any)}`
    if (p.proficiency?.length && !p.proficiency.some(hasProf)) return `Needs proficiency with ${p.proficiency.map(x => R.proficiencyNames[x] ?? local(x)).join(' or ')}`
    if (p.spellcasting === 'class' && !canCast(true)) return 'Needs the Spellcasting or Pact Magic feature'
    if (p.spellcasting === true && !canCast()) return 'Needs the ability to cast at least one spell'
    if (p.species?.length && !p.species.some(s => speciesTags.has(s.toLowerCase()))) return `Needs ${speciesListText(p.species, rules)}`
    return null
  }

  // What was picked, with each pick's rules text, for the feature's details.
  const detailsFor = (c: Choice | undefined, ids: string[]): ResolvedFeature['chosenDetails'] => {
    if (!c || !ids.length) return undefined
    const out = ids.flatMap(id => {
      const o = choiceOptions(rules, c).find(x => x.id === id)
      if (o) return [{ id, name: o.name, desc: o.desc }]
      const sp = rules.spells.get(id)
      return sp ? [{ id, name: sp.name, desc: '' }] : []
    })
    return out.length ? out : undefined
  }

  const optionAllowed = (o: Option, classLevel: number) => {
    if (o.prereq?.level && classLevel < o.prereq.level) return false
    if (o.prereq?.option && !chosenOptions.has(o.prereq.option)) return false
    // Spell prerequisites (Agonizing Blast needs eldritch blast) are checked
    // against the final spell list once spells are resolved.
    return true
  }

  const addFeature = (f: Feature, source: string, ctx: { classId?: string; level?: number; classLevel?: number }, stored?: string[]) => {
    for (const r of f.replaces ?? []) replaced.add(r)
    const ids = (stored ?? []).filter(s => typeof s === 'string')
    if (!f.hidden) {
      features.push({
        id: f.id, name: f.name, desc: f.desc, source,
        chosen: ids.length ? ids.map(id => optionName(f.choice, id)) : undefined,
        chosenDetails: detailsFor(f.choice, ids),
        ...(sheetOnly(f) ? { sheetOnly: true } : {}),
      })
    }
    takeGrants(f.grants, source, ctx.classId, f.id, f.name)
  }
  // A spell a feature grants counts as known right away, so later choices
  // (Pact of the Tome, Magical Secrets) don't offer it again.
  function noteSpell(g: Grant, from: string) {
    if (g.type !== 'spell' || known.has(g.spell)) return
    if ((g.minLevel ?? 1) <= Math.max(1, build.levels?.length ?? 0)) known.set(g.spell, from)
  }

  // ── Species ──
  const originProficiencies: Sheet['originProficiencies'] = []
  let speciesInfo: Sheet['species'] = null
  let speed: number | null = null
  if (!build.species) {
    choices.push({ scope: 'species', key: 'species', title: 'Species', kind: 'option', pick: 1, options: [], selected: [], source: 'Species' })
  } else {
    const sp = rules.species.get(build.species)
    if (!sp) problems.push(`${gone(build.species, `Unknown species "${build.species}"`)}.`)
    else {
      const children = [...rules.species.values()].filter(s => s.parent === sp.id)
      if (children.length) problems.push(`Choose a subspecies of ${sp.name}.`)
      const chain = sp.parent && rules.species.get(sp.parent) ? [rules.species.get(sp.parent)!, sp] : [sp]
      speciesInfo = { id: sp.id, name: sp.name }
      const storeOf = (k: string) => build.speciesChoices?.[k]
      for (const s of chain) {
        speciesTags.add(s.id.toLowerCase()).add(s.name.toLowerCase())
        if (s.size) speciesTags.add(`size:${s.size.toLowerCase()}`)
        if (s.speed) speed = s.speed
        for (const [a, n] of Object.entries(s.abilityBonuses ?? {})) addBonus(a as Ability, n ?? 0, s.name)
        for (const l of s.languages ?? []) { proficient.add(l); originProficiencies.push({ id: l, source: s.name }) }
        for (const f of s.features ?? []) {
          const stored = build.speciesChoices?.[f.id]
          addFeature(f, s.name, {}, stored)
          for (const g of f.grants ?? []) {
            if (g.type === 'proficiency') originProficiencies.push({ id: g.value, source: s.name, via: f.name })
          }
          if (f.choice) handleChoice(f, f.choice, 'species', f.id, stored, s.name, { level: undefined, storeOf })
        }
      }
    }
  }

  // ── Background ──
  let backgroundInfo: Sheet['background'] = null
  if (build.background) {
    const bg = rules.backgrounds.get(build.background)
    if (!bg) problems.push(`${gone(build.background, `Unknown background "${build.background}"`)}.`)
    else {
      backgroundInfo = { id: bg.id, name: bg.name }
      for (const p of bg.proficiencies) { proficient.add(p); originProficiencies.push({ id: p, source: bg.name }) }
      features.push({ id: `${bg.id}:feature`, name: bg.feature.name, desc: bg.feature.desc, source: bg.name })
      const storeOf = (k: string) => build.backgroundChoices?.[k]
      for (const c of bg.choices ?? []) {
        handleChoice({ id: c.id, name: c.name, desc: '' }, c, 'background', c.id, build.backgroundChoices?.[c.id], bg.name, { storeOf })
      }
    }
  }

  // ── Levels ──
  const levels = build.levels ?? []
  if (opts.partyLevel != null && levels.length > opts.partyLevel) {
    problems.push(`Level ${levels.length} is above the party level (${opts.partyLevel}).`)
  }
  const classLevel = new Map<string, number>()
  const subclassOf = new Map<string, SubclassDef>()
  const saves = new Set<Ability>()
  let hpRolls = 0
  const hitDice = new Map<number, number>()
  let firstClass: ClassDef | null = null

  const scoreNow = (a: Ability) => base[a] + bonus[a]
  const meets = (req: ClassDef['multiclass']['prereq']) => {
    const all = Object.entries(req.all ?? {}).every(([a, min]) => scoreNow(a as Ability) >= (min ?? 0))
    const any = !req.any?.length || req.any.some(o => Object.entries(o).every(([a, min]) => scoreNow(a as Ability) >= (min ?? 0)))
    return all && any
  }

  const timelineRaw: { level: number; cls: ClassDef; classLevel: number; hpRaw: number; f0: number; f1: number; c0: number; c1: number }[] = []
  levels.forEach((lv, i) => {
    const charLevel = i + 1
    const cls = rules.classes.get(lv.class)
    if (!cls) { problems.push(`Level ${charLevel}: ${gone(lv.class, `unknown class "${lv.class}"`)}.`); return }
    const f0 = features.length, c0 = choices.length, hp0 = hpRolls
    const n = (classLevel.get(cls.id) ?? 0) + 1
    if (i > 0 && n === 1) {
      // Multiclassing: the new class's prerequisites and every current class's.
      if (!meets(cls.multiclass.prereq)) problems.push(`Level ${charLevel}: you don't meet the ability prerequisites to multiclass into ${cls.name}.`)
      for (const id of classLevel.keys()) {
        const c = rules.classes.get(id)
        if (c && !meets(c.multiclass.prereq)) problems.push(`Level ${charLevel}: multiclassing also needs ${c.name}'s prerequisites.`)
      }
    }
    classLevel.set(cls.id, n)
    hitDice.set(cls.hitDie, (hitDice.get(cls.hitDie) ?? 0) + 1)
    const src = `${cls.name} ${n}`
    const ctx = { classId: cls.id, level: charLevel, classLevel: n, storeOf: (k: string) => lv.choices?.[k] }

    // Proficiencies and skills from the class itself.
    if (i === 0) {
      firstClass = cls
      for (const s of cls.savingThrows) saves.add(s)
      for (const p of cls.proficiencies) proficient.add(p)
      if (cls.skillChoice.pick) {
        handleChoice({ id: 'class-skills', name: `${cls.name} skills`, desc: '' },
          { kind: 'skill', pick: cls.skillChoice.pick, from: cls.skillChoice.from }, 'level', 'class-skills', lv.choices?.['class-skills'], src, ctx)
      }
    } else if (n === 1) {
      for (const p of cls.multiclass.proficiencies) proficient.add(p)
      const sc = cls.multiclass.skillChoice
      if (sc?.pick) {
        handleChoice({ id: 'class-skills', name: `${cls.name} skill`, desc: '' },
          { kind: 'skill', pick: sc.pick, from: sc.from }, 'level', 'class-skills', lv.choices?.['class-skills'], src, ctx)
      }
    }

    // Hit points: the first level is the full die; after that, the roll (or the average).
    if (i === 0) hpRolls += cls.hitDie
    else {
      const rolled = lv.hp
      if (rolled == null) hpRolls += averageHp(cls.hitDie)
      else if (!(Number.isInteger(rolled) && rolled >= 1 && rolled <= cls.hitDie)) {
        problems.push(`Level ${charLevel}: a d${cls.hitDie} can't roll ${rolled}.`)
        hpRolls += averageHp(cls.hitDie)
      } else hpRolls += rolled
    }

    // Class features at this class level.
    const gained = cls.levels[String(n)] ?? []
    for (const fid of gained) {
      const f = cls.features[fid]
      if (!f) continue
      if (fid === R.subclassChoiceFeatures[cls.id] || (n === cls.subclassLevel && fid.endsWith(':subclass'))) {
        const stored = lv.choices?.subclass ?? []
        const options = [...rules.subclasses.values()].filter(s => s.class === cls.id).map(s => ({ id: s.id, name: s.name }))
        choices.push({ scope: 'level', level: charLevel, key: 'subclass', title: cls.subclassTitle, kind: 'subclass', pick: 1, options, selected: stored, source: src })
        const sub = stored[0] ? rules.subclasses.get(stored[0]) : undefined
        if (stored[0] && !sub && rules.turnedOff.has(stored[0])) problems.push(`Level ${charLevel}: ${gone(stored[0], '')}.`)
        else if (stored[0] && (!sub || sub.class !== cls.id)) problems.push(`Level ${charLevel}: "${stored[0]}" isn't a ${cls.name} ${cls.subclassTitle.toLowerCase()}.`)
        if (sub && sub.class === cls.id) subclassOf.set(cls.id, sub)
        addFeature({ ...f, hidden: true }, src, ctx)
        continue
      }
      const stored = lv.choices?.[fid]
      addFeature(f, src, ctx, stored)
      if (f.choice) {
        const pick = f.choice.pickFromCounter ? counterDelta(cls, f.choice.pickFromCounter, n) : f.choice.pick
        handleChoice(f, f.choice, 'level', fid, stored, src, { ...ctx, pick })
      }
    }
    // Choices that grow with a counter on later levels (more invocations). The
    // new picks join the feature's list, so the sheet shows all of them.
    for (const fid of new Set(Object.values(cls.levels).flat())) {
      const f = cls.features[fid]
      if (!f?.choice?.pickFromCounter || gained.includes(fid)) continue
      if (!firstLevelWith(cls, fid, n)) continue
      const pick = counterDelta(cls, f.choice.pickFromCounter, n)
      if (pick <= 0) continue
      const stored = lv.choices?.[fid]
      handleChoice(f, f.choice, 'level', fid, stored, src, { ...ctx, pick })
      const ids = (stored ?? []).filter(s => typeof s === 'string')
      const rf = features.find(x => x.id === fid)
      if (rf && ids.length) {
        rf.chosen = [...(rf.chosen ?? []), ...ids.map(id => optionName(f.choice, id))]
        rf.chosenDetails = [...(rf.chosenDetails ?? []), ...(detailsFor(f.choice, ids) ?? [])]
      }
    }

    // Subclass features at this class level.
    const sub = subclassOf.get(cls.id)
    if (sub) {
      for (const fid of sub.levels[String(n)] ?? []) {
        const f = sub.features[fid]
        if (!f) continue
        const stored = lv.choices?.[fid]
        addFeature(f, `${sub.name} ${n}`, ctx, stored)
        if (f.choice) handleChoice(f, f.choice, 'level', fid, stored, `${sub.name} ${n}`, ctx)
      }
    }
    timelineRaw.push({ level: charLevel, cls, classLevel: n, hpRaw: hpRolls - hp0, f0, f1: features.length, c0, c1: choices.length })
  })

  // ── Totals ──
  const total = levels.length
  const profBonus = R.proficiencyBonus[Math.max(0, Math.min(19, total - 1))] ?? 2
  const abilities = {} as Sheet['abilities']
  for (const a of ABILITIES) {
    const score = base[a] + bonus[a]
    if (score > 20) problems.push(`${ABILITY_NAMES[a]} would be ${score}; the maximum is 20.`)
    abilities[a] = {
      base: base[a], score: Math.min(20, score), mod: mod(Math.min(20, score)),
      parts: [{ label: 'Rolled', value: base[a] }, ...bonusParts[a]], capped: score > 20,
    }
  }
  const conMod = abilities.con.mod
  const hpPerLevel = grantsFrom.reduce((n, g) => n + (g.grant.type === 'hpPerLevel' ? g.grant.value : 0), 0)
  const hpMax = total ? hpRolls + total * conMod + total * hpPerLevel : 0

  for (const g of grantsFrom) if (g.grant.type === 'proficiency') proficient.add(g.grant.value)
  // Saving throw proficiency from a feat or feature (Resilient).
  for (const p of proficient) if (p.startsWith('save:') && ABILITIES.includes(p.slice(5) as Ability)) saves.add(p.slice(5) as Ability)
  const half = grantsFrom.some(g => g.grant.type === 'halfProficiency')

  const savingThrows = {} as Sheet['savingThrows']
  for (const a of ABILITIES) savingThrows[a] = { proficient: saves.has(a), bonus: abilities[a].mod + (saves.has(a) ? profBonus : 0) }

  const skills = R.skills.map(s => {
    const prof = expertise.has(s.id) ? 'expertise' : proficient.has(`skill:${s.id}`) ? 'proficient' : half ? 'half' : 'none'
    const extra = prof === 'expertise' ? profBonus * 2 : prof === 'proficient' ? profBonus : prof === 'half' ? Math.floor(profBonus / 2) : 0
    return { id: s.id, name: s.name, ability: s.ability, proficiency: prof as Sheet['skills'][number]['proficiency'], bonus: abilities[s.ability].mod + extra }
  })
  for (const e of expertise) if (!proficient.has(`skill:${e}`)) problems.push(`Expertise in ${e} needs proficiency in it first.`)

  const named = (prefix: string) => [...proficient].filter(p => p.startsWith(prefix)).map(p => R.proficiencyNames[p] ?? local(p)).sort()
  const proficiencies = {
    armor: named('armor:'),
    weapons: named('weapon:'),
    tools: named('tool:'),
    languages: named('language:'),
  }

  // Spells from species and features (racial cantrips, bonus cantrips), known
  // before the class lists so those don't offer them a second time.
  for (const g of grantsFrom) {
    if (g.grant.type !== 'spell') continue
    if ((g.grant.minLevel ?? 1) > Math.max(1, total) || known.has(g.grant.spell)) continue
    known.set(g.grant.spell, findFeature(rules, g.feature)?.name ?? g.source)
  }

  // ── Spellcasting ──
  const spellcasting: SpellcastingInfo[] = []
  const spellLists: Sheet['spells'] = []
  let casterLevel = 0
  let casterClasses = 0
  let pact: Sheet['pact'] = null
  let singleSlots: number[] | null = null
  for (const [cid, n] of classLevel) {
    const cls = rules.classes.get(cid)!
    const sub = subclassOf.get(cid)
    // A subclass can bring the spellcasting (Eldritch Knight); it then names it.
    const sc = cls.spellcasting ?? sub?.spellcasting
    const casterName = cls.spellcasting || !sub ? cls.name : sub.name
    const counts = (s: { classLevel: number; requires?: string }) => s.classLevel <= n && (!s.requires || chosenOptions.has(s.requires))
    const always = (sub?.spells ?? [])
      .filter(s => s.mode === 'always' && counts(s))
      .map(s => rules.spells.get(s.spell)).filter((s): s is SpellDef => !!s)
    const expanded = new Set((sub?.spells ?? []).filter(s => s.mode === 'expanded' && counts(s)).map(s => s.spell))
    // Picks left over from before a class or subclass change (a fighter who
    // was an Eldritch Knight) are ignored here; the builder drops them
    // (dropUnusedSpells). They used to show as "Fighter doesn't cast spells"
    // and block finishing a level.
    if (!sc) continue
    // The lists its spells come from: its own class's (or the one it borrows),
    // plus any the subclass adds (Divine Soul: the cleric's).
    const lists = [sc.list ?? cid, ...(sub?.spellLists ?? [])]
    const listName = lists.map(id => rules.classes.get(id)?.name.toLowerCase() ?? local(id)).join(' or ')
    const schools = sc.schools?.length ? new Set(sc.schools.map(x => x.toLowerCase())) : null
    const anySchool = sc.anySchool?.[n - 1] ?? 0
    const schoolsText = (sc.schools ?? []).map(x => x.toLowerCase()).join(' or ')
    const spellsNote = schools
      ? `Spells of 1st level or higher must be ${schoolsText}${anySchool ? `, except ${anySchool} that can be from any school` : ''}.`
      : undefined
    const m = abilities[sc.ability].mod
    let maxSpellLevel = 0
    if (sc.pact) {
      const p = sc.pact[n - 1]
      if (p?.count) { pact = { count: p.count, level: p.level }; maxSpellLevel = p.level }
    } else if (sc.slots) {
      const row = sc.slots[n - 1] ?? []
      maxSpellLevel = row.reduce((hi, c, i) => (c > 0 ? i + 1 : hi), 0)
      casterClasses++
      casterLevel += sc.progression === 'full' ? n : sc.progression === 'half' ? Math.floor(n / 2) : Math.floor(n / 3)
      singleSlots = row
    }
    const cantripsAllowed = sc.cantripsKnown?.[n - 1] ?? 0
    // How many spells, and the sum spelled out so the player can check it.
    const modText = `${ABILITY_NAMES[sc.ability]} modifier (${m >= 0 ? `+${m}` : m})`
    const levelText = `${cls.name.toLowerCase()} level`
    const atLeastOne = (v: number) => (v < 1 ? ', but never less than 1' : '')
    let spellsAllowed: number
    let spellsFormula: string | undefined
    let preparedAllowed: number | undefined
    let preparedFormula: string | undefined
    let spellbookExtra: number | undefined
    if (sc.mode === 'known') {
      spellsAllowed = sc.spellsKnown?.[n - 1] ?? 0
    } else if (sc.mode === 'prepared') {
      const half = sc.progression === 'half'
      const lv = half ? Math.floor(n / 2) : n
      spellsAllowed = Math.max(1, m + lv)
      spellsFormula = `${modText} + ${half ? `half your ${levelText}, rounded down (${lv})` : `${levelText} (${lv})`}${atLeastOne(m + lv)}`
    } else {
      // A wizard's spellbook: six 1st-level spells to start, two more each level.
      // Spells copied from scrolls or other books come on top, as the DM allows.
      const extra = Math.max(0, Math.floor(opts.spellbookExtra ?? 0))
      spellsAllowed = 6 + 2 * (n - 1) + extra
      spellsFormula = (n === 1 ? '6 at 1st level' : `6 at 1st level + 2 for each ${levelText} after that (${n - 1} × 2)`)
        + (extra ? ` + ${extra} copied from scrolls or other books (allowed by your DM)` : '')
      if (extra) spellbookExtra = extra
      preparedAllowed = Math.max(1, m + n)
      preparedFormula = `${modText} + ${levelText} (${n})${atLeastOne(m + n)}`
    }
    const onList = (s: SpellDef) => s.classes.some(c => lists.includes(c)) || expanded.has(s.id)
    const picked = build.spells?.[cid] ?? { cantrips: [], spells: [] }
    const prepared = sc.mode === 'spellbook' ? (picked.prepared ?? []) : []
    // A spell you already know from a feature (Pact of the Tome, a racial
    // cantrip) isn't offered again; a pick like that shows up in `problems`.
    const offer = (s: SpellDef) => !known.has(s.id)
    const all = [...rules.spells.values()]
    const granted = [...known].map(([id, source]) => ({ s: rules.spells.get(id), source }))
      .filter((g): g is { s: SpellDef; source: string } => !!g.s && onList(g.s))
      .map(g => ({ ...spellRef(g.s), source: g.source }))
    const info: SpellcastingInfo = {
      classId: cid, className: casterName, ability: sc.ability, mode: sc.mode,
      saveDc: 8 + profBonus + m, attackBonus: profBonus + m,
      cantripsAllowed, spellsAllowed, spellsFormula, spellsNote, preparedAllowed, preparedFormula, spellbookExtra, maxSpellLevel,
      options: {
        cantrips: all.filter(s => s.level === 0 && onList(s) && offer(s)).map(spellRef),
        spells: all.filter(s => s.level >= 1 && s.level <= maxSpellLevel && onList(s) && offer(s)).map(spellRef),
      },
      fromFeatures: {
        cantrips: granted.filter(s => s.level === 0),
        spells: granted.filter(s => s.level >= 1),
      },
    }
    spellcasting.push(info)

    for (const id of [...picked.cantrips, ...picked.spells]) {
      if (known.has(id)) problems.push(`${casterName}: you already know ${rules.spells.get(id)?.name ?? id} from ${known.get(id)}; pick another.`)
    }
    const cantrips = picked.cantrips.map(id => rules.spells.get(id))
    const spells = picked.spells.map(id => rules.spells.get(id))
    if (picked.cantrips.length > cantripsAllowed) problems.push(`${casterName}: ${picked.cantrips.length} cantrips, but you know ${cantripsAllowed}.`)
    if (picked.spells.length > spellsAllowed) {
      problems.push(sc.mode === 'spellbook'
        ? `${casterName}: ${picked.spells.length} spells in your spellbook, but it has room for ${spellsAllowed}. Copied one from a scroll or another book? Ask your DM to allow it.`
        : `${casterName}: ${picked.spells.length} spells, but you ${sc.mode === 'prepared' ? 'can prepare' : 'know'} ${spellsAllowed}.`)
    }
    if (preparedAllowed != null && prepared.length > preparedAllowed) {
      problems.push(`${casterName}: ${prepared.length} spells prepared, but you can prepare ${preparedAllowed}.`)
    }
    for (const id of prepared) {
      if (!picked.spells.includes(id)) problems.push(`${casterName}: ${nameOf(rules, id)} is prepared but isn't in your spellbook.`)
    }
    picked.cantrips.forEach((id, k) => {
      const s = cantrips[k]
      if (!s) problems.push(`${casterName}: ${gone(id, `${nameOf(rules, id)} isn't in this campaign's rules`)}. Pick another, or ask your DM to add it.`)
      else if (s.level !== 0 || !onList(s)) problems.push(`${casterName}: ${s.name} isn't a ${listName} cantrip.`)
    })
    picked.spells.forEach((id, k) => {
      const s = spells[k]
      if (!s) problems.push(`${casterName}: ${gone(id, `${nameOf(rules, id)} isn't in this campaign's rules`)}. Pick another, or ask your DM to add it.`)
      else if (!onList(s)) problems.push(`${casterName}: ${s.name} isn't on the ${listName} list.`)
      else if (s.level < 1 || s.level > maxSpellLevel) problems.push(`${casterName}: ${s.name} is level ${s.level}; you can learn up to level ${maxSpellLevel}.`)
    })
    if (schools) {
      const offSchool = spells.filter((s): s is SpellDef => !!s && s.level >= 1 && !schools.has(s.school.toLowerCase()))
      if (offSchool.length > anySchool) {
        problems.push(`${casterName}: ${offSchool.length} of your spells (${offSchool.map(s => s.name).join(', ')}) aren't ${schoolsText}; ${anySchool ? `only ${anySchool} can be from any school` : 'all must be'} at this level.`)
      }
    }
    const book = spells.filter((s): s is SpellDef => !!s).map(spellRef)
    const preparedRefs = book.filter(s => prepared.includes(s.id))
    spellLists.push({
      source: casterName,
      cantrips: cantrips.filter((s): s is SpellDef => !!s).map(spellRef),
      spells: book,
      always: always.map(spellRef),
      ...(sc.mode === 'spellbook' ? { spellbook: true } : {}),
      ...(preparedRefs.length ? { prepared: preparedRefs } : {}),
    })
  }
  const slots = casterClasses > 1
    ? (R.multiclassSlots[casterLevel - 1] ?? Array(9).fill(0))
    : singleSlots ?? Array(9).fill(0)

  // Spells from features and traits, grouped by where they came from
  // ("Pact of the Tome", "Infernal Legacy").
  const bySource = new Map<string, SpellDef[]>()
  for (const [id, src] of known) {
    const s = rules.spells.get(id)
    if (s) (bySource.get(src) ?? bySource.set(src, []).get(src)!).push(s)
  }
  for (const [src, list] of bySource) {
    spellLists.push({ source: src, cantrips: list.filter(s => s.level === 0).map(spellRef), spells: list.filter(s => s.level > 0).map(spellRef), always: [] })
  }

  // Option prerequisites on spells (Agonizing Blast needs eldritch blast).
  const allSpellIds = new Set(spellLists.flatMap(l => [...l.cantrips, ...l.spells, ...l.always].map(s => s.id)))
  for (const c of [...rules.classes.values()]) {
    for (const f of Object.values(c.features)) {
      for (const o of f.choice?.options ?? []) {
        if (o.prereq?.spell && chosenOptions.has(o.id) && !allSpellIds.has(o.prereq.spell)) {
          problems.push(`${o.name} needs the spell ${rules.spells.get(o.prereq.spell)?.name ?? o.prereq.spell}.`)
        }
      }
    }
  }

  // ── Cheat sheet ──
  const ctxFor = (classId?: string) => (classId ? classLevel.get(classId) ?? 0 : 0)
  const fill = (tpl: string | undefined, classId?: string) => (tpl ?? '').replace(/\{(\w+)(?::([\w-]+))?\}/g, (_, kind: string, arg?: string) => {
    if (kind === 'prof') return String(profBonus)
    if (kind === 'mod' && arg) return String(Math.max(1, abilities[arg as Ability]?.mod ?? 0))
    if (kind === 'level' && !arg) return String(total)
    if (kind === 'level' && arg) {
      const hit = [...classLevel].find(([id]) => local(id) === arg)
      return String(hit?.[1] ?? 0)
    }
    if (kind === 'counter' && arg && classId) {
      const cls = rules.classes.get(classId)
      return String(cls?.counters?.[arg]?.[ctxFor(classId) - 1] ?? '?')
    }
    return '?'
  })
  const firstSentence = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim()
    const m = t.match(/^(.{20,220}?[.!?])(\s|$)/)
    return m ? m[1] : t.slice(0, 200)
  }

  const cheat: Sheet['cheat'] = { attacks: 1, action: [], bonus: [], reaction: [], other: [], bonusSpells: [], reactionSpells: [] }
  const hasSpells = spellLists.some(l => l.cantrips.length || l.spells.length || l.always.length)
  for (const b of R.baseActions) {
    if (b.requires === 'spellcasting' && !hasSpells) continue
    cheat[b.economy].push({ name: b.name, summary: b.summary, source: 'Rules' })
  }
  for (const g of grantsFrom) {
    if (replaced.has(g.feature)) continue
    if (g.grant.type === 'extraAttack') cheat.attacks = Math.max(cheat.attacks, g.grant.attacks)
    if (g.grant.type !== 'action') continue
    if ((g.grant.minLevel ?? 1) > Math.max(1, total)) continue
    const f = findFeature(rules, g.feature)
    cheat[g.grant.economy].push({
      name: g.grant.name ?? f?.name ?? 'Feature',
      summary: fill(g.grant.summary ?? firstSentence(f?.desc ?? ''), g.classId),
      uses: g.grant.uses ? fill(g.grant.uses, g.classId) : undefined,
      source: g.source,
    })
  }
  for (const item of opts.items ?? []) {
    for (const p of item.properties) {
      if (!p.economy) continue
      cheat[p.economy].push({ name: p.name, summary: firstSentence(p.desc), source: item.name })
    }
  }
  if (cheat.attacks > 1) {
    const atk = cheat.action.find(e => e.name === 'Attack')
    if (atk) atk.summary = `Make ${cheat.attacks} weapon attacks (Extra Attack). Grapple or shove replaces one attack.`
  }
  // What a player looks for first: Attack and Cast a Spell, then everything
  // that is theirs (features, items), then the basic actions anyone has.
  const rank = (e: CheatEntry) => (e.source !== 'Rules' ? 1 : e.name === 'Attack' || e.name === 'Cast a Spell' ? 0 : 2)
  for (const k of ['action', 'bonus', 'reaction', 'other'] as const) {
    cheat[k] = cheat[k].map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).map(x => x.e)
  }
  const seen = new Set<string>()
  for (const l of spellLists) {
    // A wizard can only cast what's prepared, once anything is marked prepared.
    for (const s of [...l.cantrips, ...(l.prepared ?? l.spells), ...l.always]) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      if (/bonus action/i.test(s.castingTime)) cheat.bonusSpells.push(s)
      else if (/reaction/i.test(s.castingTime)) cheat.reactionSpells.push(s)
    }
  }

  // ── Resources ──
  // Every limited use from features (Rage 3/long rest, Second Wind) and every
  // pool (sorcery points, Lay on Hands), as they stand at this level. A later
  // version of a feature takes over its name (Action Surge 1 use → 2 uses).
  const resourceMap = new Map<string, SheetResource>()
  const whose = (source: string) => source.replace(/\s+\d+$/, '')   // "Sorcerer 2" → "Sorcerer"
  for (const g of grantsFrom) {
    if (replaced.has(g.feature) || (g.grant.type !== 'action' && g.grant.type !== 'resource')) continue
    if (('minLevel' in g.grant ? g.grant.minLevel ?? 1 : 1) > Math.max(1, total)) continue
    if (g.grant.type === 'action') {
      // "(shared)" uses come out of a pool listed on its own (Channel Divinity).
      if (!g.grant.uses || /\(shared\)/i.test(g.grant.uses)) continue
      const m = fill(g.grant.uses, g.classId).match(/^\s*(\d+)\s*\/\s*(.+)$/)
      if (!m) continue
      const name = g.grant.name ?? findFeature(rules, g.feature)?.name ?? 'Feature'
      resourceMap.set(name, { name, amount: Number(m[1]) >= 999 ? 'unlimited' : m[1], per: m[2].trim(), source: whose(g.source) })
    } else {
      // {mod:x} is the plain modifier here ("1 + Charisma modifier"); the
      // total is at least 1.
      const plain = g.grant.max.replace(/\{mod:(\w+)\}/g, (_, a: string) => String(abilities[a as Ability]?.mod ?? 0))
      const v = arith(fill(plain, g.classId))
      const n = v == null ? null : Math.max(1, Math.floor(v))
      resourceMap.set(g.grant.name, {
        name: g.grant.name,
        amount: n == null ? '?' : n >= 999 ? 'unlimited' : `${n}${g.grant.unit ? ` ${g.grant.unit}` : ''}`,
        ...(g.grant.per ? { per: g.grant.per } : {}),
        ...(g.grant.note ? { note: fill(g.grant.note, g.classId) } : {}),
        source: whose(g.source),
      })
    }
  }
  const resources = [...resourceMap.values()]

  // Spell choices count toward completeness too.
  const spellsIncomplete = spellcasting.some(sc => {
    const picked = build.spells?.[sc.classId] ?? { cantrips: [], spells: [] }
    // Prepared lists are optional; a known list or a spellbook has to be filled
    // (bar the places the DM allowed for copied spells).
    return picked.cantrips.length < sc.cantripsAllowed ||
      (sc.mode !== 'prepared' && sc.spellsAllowed != null && picked.spells.length < sc.spellsAllowed - (sc.spellbookExtra ?? 0))
  })

  const hitDiceText = [...hitDice].sort((a, b) => b[0] - a[0]).map(([die, count]) => `${count}d${die}`).join(' + ')
  const complete = problems.length === 0 && !!build.species && !!build.background && total > 0 && !spellsIncomplete &&
    choices.every(c => c.kind === 'asi'
      ? c.selected.length === 2 || (c.selected.length === 1 && c.selected[0].startsWith('feat:'))
      : c.selected.length >= c.pick)

  void firstClass
  const timeline: TimelineLevel[] = timelineRaw.map(t => ({
    level: t.level,
    classId: t.cls.id,
    className: t.cls.name,
    classLevel: t.classLevel,
    hpGained: t.hpRaw + conMod + hpPerLevel,
    // Everything gained at that level, including what later levels replaced
    // (the timeline is history; the sheet shows only what's current).
    gained: features.slice(t.f0, t.f1),
    choices: choices.slice(t.c0, t.c1),
    ...(() => {
      const sub = subclassOf.get(t.cls.id)
      const now = maxSpellLevelAt(t.cls, t.classLevel, sub)
      return now > maxSpellLevelAt(t.cls, t.classLevel - 1, sub) ? { newSpellLevel: now } : {}
    })(),
  }))
  return {
    level: total,
    classLevels: [...classLevel].map(([id, level]) => {
      const sub = subclassOf.get(id)
      return { id, name: rules.classes.get(id)!.name, level, ...(sub ? { subclass: { id: sub.id, name: sub.name } } : {}) }
    }),
    species: speciesInfo,
    background: backgroundInfo,
    profBonus,
    abilities,
    hpMax,
    hitDice: hitDiceText,
    speed,
    savingThrows,
    skills,
    proficiencies,
    features: features.filter(f => !replaced.has(f.id)),
    spellcasting,
    slots,
    pact,
    resources,
    spells: spellLists,
    cheat,
    choices,
    originProficiencies,
    problems,
    complete,
    timeline,
  }
}

// ── Looking ahead ────────────────────────────────────────────────────────────

export interface PreviewLevel {
  classId: string
  className: string
  classLevel: number
  features: { name: string; desc: string; choice?: string }[]
}

// The next few levels of each class the character has (read-only preview).
// Subclass features show once the subclass is chosen; before that the level
// that picks it says so.
export function previewLevels(sheet: Sheet, rules: Rules, count = 4): PreviewLevel[] {
  const out: PreviewLevel[] = []
  for (const cl of sheet.classLevels) {
    const cls = rules.classes.get(cl.id)
    if (!cls) continue
    const sub = cl.subclass ? rules.subclasses.get(cl.subclass.id) : undefined
    for (let n = cl.level + 1; n <= Math.min(20, cl.level + count); n++) {
      const list: PreviewLevel['features'] = []
      for (const fid of cls.levels[String(n)] ?? []) {
        const f = cls.features[fid]
        if (!f || f.hidden) continue
        const isSubclass = fid === rules.ruleset.subclassChoiceFeatures[cls.id]
        list.push({
          name: f.name, desc: f.desc,
          choice: isSubclass ? `Choose your ${cls.subclassTitle.toLowerCase()}` : f.choice?.kind === 'asi' ? 'Ability scores or a feat' : f.choice ? 'You choose' : undefined,
        })
      }
      for (const fid of sub?.levels[String(n)] ?? []) {
        const f = sub!.features[fid]
        if (f && !f.hidden) list.push({ name: f.name, desc: f.desc, choice: f.choice ? 'You choose' : undefined })
      }
      const sc = cls.spellcasting ?? sub?.spellcasting
      if (sc) {
        const before = sc.slots?.[n - 2] ?? [], after = sc.slots?.[n - 1] ?? []
        const newLevel = after.findIndex((c, i) => c > 0 && !(before[i] > 0))
        if (newLevel >= 0) list.push({ name: `${ordinalWord(newLevel + 1)}-level spells`, desc: 'You can now learn and cast spells of this level.' })
        if (sc.pact && sc.pact[n - 1]?.level > (sc.pact[n - 2]?.level ?? 0)) list.push({ name: `${ordinalWord(sc.pact[n - 1].level)}-level pact slots`, desc: 'Your pact slots are now this level.' })
      }
      out.push({ classId: cls.id, className: cls.name, classLevel: n, features: list })
    }
  }
  return out
}

const ordinalWord = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)

// ── What changed ─────────────────────────────────────────────────────────────

export interface SheetChange { group: 'level' | 'numbers' | 'features' | 'spells' | 'skills'; text: string }

// Before and after, as lines a player can copy onto the paper sheet (after a
// level-up) or the DM can skim (changes since their last review).
export function diffSheets(before: Sheet | null, after: Sheet): SheetChange[] {
  const out: SheetChange[] = []
  const b = before
  const classText = (s: Sheet) => s.classLevels.map(c => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass.name})` : ''}`).join(' / ')
  if (!b || b.level !== after.level || classText(b) !== classText(after)) {
    out.push({ group: 'level', text: b ? `Level ${b.level} → ${after.level}: ${classText(after)}` : `Level ${after.level}: ${classText(after)}` })
  }
  const num = (label: string, x: number | undefined, y: number, fmt = (n: number) => String(n)) => {
    if (x === undefined || x !== y) out.push({ group: 'numbers', text: x === undefined ? `${label}: ${fmt(y)}` : `${label}: ${fmt(x)} → ${fmt(y)}` })
  }
  const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))
  num('Max HP', b?.hpMax, after.hpMax)
  if (!b || b.hitDice !== after.hitDice) out.push({ group: 'numbers', text: `Hit dice: ${after.hitDice}` })
  num('Proficiency bonus', b?.profBonus, after.profBonus, sign)
  for (const a of ABILITIES) {
    const x = b?.abilities[a].score, y = after.abilities[a].score
    if (x !== y) out.push({ group: 'numbers', text: `${ABILITY_NAMES[a]}: ${x ?? '—'} → ${y} (${sign(after.abilities[a].mod)})` })
  }
  for (const sc of after.spellcasting) {
    const old = b?.spellcasting.find(x => x.classId === sc.classId)
    if (!old || old.saveDc !== sc.saveDc || old.attackBonus !== sc.attackBonus) {
      out.push({ group: 'numbers', text: `${sc.className} spell save DC ${sc.saveDc}, spell attack ${sign(sc.attackBonus)}` })
    }
  }
  const slots = (s: Sheet | null) => s ? s.slots.map((n, i) => (n ? `${ordinalWord(i + 1)} ${n}` : '')).filter(Boolean).join(', ') : ''
  if (slots(b) !== slots(after) && slots(after)) out.push({ group: 'numbers', text: `Spell slots: ${slots(after)}` })
  const pact = (s: Sheet | null) => (s?.pact ? `${s.pact.count} × ${ordinalWord(s.pact.level)}` : '')
  if (pact(b) !== pact(after) && pact(after)) out.push({ group: 'numbers', text: `Pact slots: ${pact(after)}` })
  // Uses that are new or grew (Rage 3 → 4, sorcery points, Lay on Hands).
  for (const r of after.resources ?? []) {
    const old = b?.resources?.find(x => x.name === r.name)
    if (old?.amount === r.amount) continue
    out.push({ group: 'numbers', text: `${r.name}: ${old ? `${old.amount} → ` : ''}${r.amount}${r.per ? ` per ${r.per}` : ''}` })
  }

  const fkey = (f: ResolvedFeature) => `${f.name}|${(f.chosen ?? []).join(',')}`
  const oldF = new Set((b?.features ?? []).map(fkey))
  const newF = new Set(after.features.map(fkey))
  for (const f of after.features) if (!oldF.has(fkey(f))) out.push({ group: 'features', text: `New: ${f.name}${f.chosen?.length ? ` (${f.chosen.join(', ')})` : ''} — ${f.source}` })
  for (const f of b?.features ?? []) if (!newF.has(fkey(f))) out.push({ group: 'features', text: `Gone: ${f.name}${f.chosen?.length ? ` (${f.chosen.join(', ')})` : ''}` })

  const spellSet = (s: Sheet | null) => new Map((s?.spells ?? []).flatMap(l => [...l.cantrips, ...l.spells, ...l.always]).map(x => [x.id, x]))
  const oldS = spellSet(b), newS = spellSet(after)
  for (const [id, s] of newS) if (!oldS.has(id)) out.push({ group: 'spells', text: `New spell: ${s.name}${s.level ? ` (${ordinalWord(s.level)})` : ' (cantrip)'}` })
  for (const [id, s] of oldS) if (!newS.has(id)) out.push({ group: 'spells', text: `Dropped spell: ${s.name}` })

  for (const s of after.skills) {
    const was = b?.skills.find(x => x.id === s.id)
    if (was && was.proficiency !== s.proficiency && (s.proficiency === 'proficient' || s.proficiency === 'expertise')) {
      out.push({ group: 'skills', text: `${s.name}: ${s.proficiency === 'expertise' ? 'expertise' : 'proficient'} (${sign(s.bonus)})` })
    }
  }
  for (const a of ABILITIES) {
    if (b && b.savingThrows[a].proficient !== after.savingThrows[a].proficient) out.push({ group: 'skills', text: `${ABILITY_NAMES[a]} saving throw: proficient` })
  }
  return out
}

// New picks at class level n for a choice driven by a counter.
function counterDelta(cls: ClassDef, counter: string, n: number): number {
  const row = cls.counters?.[counter] ?? []
  return Math.max(0, (row[n - 1] ?? 0) - (n > 1 ? row[n - 2] ?? 0 : 0))
}

// An entry's book ids: none, one, or several (printed in more than one book).
export function sourceIds(source: Source | undefined): string[] {
  return source == null ? [] : Array.isArray(source) ? source : [source]
}

// A choice's options, or the ones it borrows from another feature (optionsFrom).
export function choiceOptions(rules: Pick<Rules, 'classes' | 'subclasses' | 'species' | 'feats'>, c: Choice | undefined): Option[] {
  if (!c) return []
  if (c.options?.length || !c.optionsFrom) return c.options ?? []
  const f = findFeature(rules as Rules, c.optionsFrom)
  return (f && 'choice' in f ? f.choice?.options : undefined) ?? []
}

// The class whose own feature this is (for borrowed options' prerequisites).
function featureOwner(rules: Rules, featureId: string): string | undefined {
  for (const c of rules.classes.values()) if (c.features[featureId]) return c.id
  for (const s of rules.subclasses.values()) if (s.features[featureId]) return s.class
  return undefined
}

// "Dwarf or a Small species", "Elf or Half-Elf", "Wood Elf".
function speciesListText(list: string[], rules?: Pick<Rules, 'species'>): string {
  return list.map(s => {
    if (s.toLowerCase().startsWith('size:')) return `a ${s.slice(5)} species`
    return rules?.species.get(s)?.name ?? (s.includes(':') ? readable(s) : s)
  }).join(' or ')
}

// "Intelligence or Wisdom 13" (same minimum), else "Strength 13 or Dexterity 15".
function eitherAbility(any: [string, number | undefined][]): string {
  const name = (a: string) => ABILITY_NAMES[a as Ability] ?? a
  return new Set(any.map(([, n]) => n)).size === 1
    ? `${any.map(([a]) => name(a)).join(' or ')} ${any[0][1]}`
    : any.map(([a, n]) => `${name(a)} ${n}`).join(' or ')
}

// A feat's prerequisites in words: "Strength 13", "Intelligence or Wisdom 13",
// "Proficiency with Medium Armor", "The ability to cast at least one spell".
export function featPrereqText(ft: FeatDef, rules?: Pick<Rules, 'ruleset' | 'species'>): string {
  const p = ft.prereq
  if (!p) return ''
  const name = (a: string) => ABILITY_NAMES[a as Ability] ?? a
  const any = Object.entries(p.anyAbilities ?? {})
  return [
    Object.entries(p.abilities ?? {}).map(([a, n]) => `${name(a)} ${n}`).join(' and '),
    any.length ? eitherAbility(any) : '',
    p.species?.length ? speciesListText(p.species, rules) : '',
    p.proficiency?.length ? `Proficiency with ${p.proficiency.map(x => rules?.ruleset.proficiencyNames[x] ?? local(x).replace(/-/g, ' ')).join(' or ')}` : '',
    p.spellcasting === 'class' ? 'The Spellcasting or Pact Magic feature' : p.spellcasting ? 'The ability to cast at least one spell' : '',
    p.text ?? '',
  ].filter(Boolean).join('; ')
}

// Whole-number sums for resource templates once filled in ("7*5", "1+-1"):
// + - * only, * first. Null for anything else.
function arith(expr: string): number | null {
  const s = expr.replace(/\s+/g, '')
  const tokens = s.match(/\d+(?:\.\d+)?|[-+*]/g)
  if (!tokens || tokens.join('') !== s) return null
  let total = 0, product = 1, sign = 1, neg = false, wantNumber = true
  for (const t of tokens) {
    if (wantNumber) {
      if (t === '-') { neg = !neg; continue }
      if (t === '+') continue
      if (t === '*') return null
      product *= (neg ? -1 : 1) * Number(t)
      neg = false; wantNumber = false
    } else if (t === '*') {
      wantNumber = true
    } else {
      total += sign * product
      product = 1; sign = t === '-' ? -1 : 1; wantNumber = true
    }
  }
  return wantNumber ? null : total + sign * product
}

// The highest spell level a class can cast at class level n (0 = none yet).
function maxSpellLevelAt(cls: ClassDef | undefined, n: number, sub?: SubclassDef): number {
  const sc = cls?.spellcasting ?? sub?.spellcasting
  if (!sc) return 0
  if (sc.pact) return sc.pact[n - 1]?.level ?? 0
  return (sc.slots?.[n - 1] ?? []).reduce((hi, c, i) => (c > 0 ? i + 1 : hi), 0)
}

// A feature that only feeds numbers and lists already on the sheet: Ability
// Score Improvement, Spellcasting, proficiencies, expertise, extra hit points,
// Extra Attack, spells learned once (Magical Secrets). Nothing to use in play,
// so the printed turn sheet leaves it out.
const SHEET_ONLY_GRANTS = new Set<Grant['type']>(['proficiency', 'hpPerLevel', 'ability', 'halfProficiency', 'extraAttack'])
const SHEET_ONLY_CHOICES = new Set<ChoiceKind>(['asi', 'skill', 'expertise', 'proficiency', 'abilityBonus', 'spell'])
function sheetOnly(f: Feature): boolean {
  if (f.grants?.some(g => g.type === 'action' || g.type === 'resource' || g.type === 'spell')) return false
  // "Spellcasting: Sorcerer", "Pact Magic"; the subclass's always-prepared lists.
  if (/^(spellcasting|pact magic)\b/i.test(f.name.trim()) || /^(oath|domain|circle) spells$/i.test(f.name.trim())) return true
  if (f.choice) return SHEET_ONLY_CHOICES.has(f.choice.kind)
  return !!f.grants?.length && f.grants.every(g => SHEET_ONLY_GRANTS.has(g.type))
}

// True once the feature has been gained at or before class level n.
function firstLevelWith(cls: ClassDef, fid: string, n: number): boolean {
  return Object.entries(cls.levels).some(([lvl, ids]) => Number(lvl) <= n && ids.includes(fid))
}

function findFeature(rules: Rules, id: string): Feature | Option | undefined {
  for (const c of rules.classes.values()) {
    if (c.features[id]) return c.features[id]
    for (const f of Object.values(c.features)) { const o = f.choice?.options?.find(x => x.id === id); if (o) return o }
  }
  for (const s of rules.subclasses.values()) {
    if (s.features[id]) return s.features[id]
    for (const f of Object.values(s.features)) { const o = f.choice?.options?.find(x => x.id === id); if (o) return o }
  }
  for (const s of rules.species.values()) {
    const f = s.features.find(x => x.id === id)
    if (f) return f
  }
  const feat = rules.feats.get(id)
  if (feat) return { id: feat.id, name: feat.name, desc: feat.desc }
  // A feat's own options (Resilient: Constitution; Martial Adept's maneuvers).
  for (const ft of rules.feats.values()) {
    for (const c of [ft.choice, ...(ft.choices ?? [])]) { const o = c?.options?.find(x => x.id === id); if (o) return o }
  }
  return undefined
}

// Any id as a person would say it: a spell, feat, invocation, subclass, skill…
// Falls back to the id made readable ("dnd2014:hex" -> "Hex").
export function nameOf(rules: Rules, id: string): string {
  if (id.startsWith('feat:')) return rules.feats.get(id.slice(5))?.name ?? rules.turnedOff?.get(id.slice(5))?.name ?? readable(id.slice(5))
  const named = rules.spells.get(id) ?? rules.subclasses.get(id) ?? rules.species.get(id) ?? rules.backgrounds.get(id) ?? findFeature(rules, id) ?? rules.turnedOff?.get(id)
  if (named) return named.name
  if ((ABILITIES as string[]).includes(id)) return ABILITY_NAMES[id as Ability]
  const skill = rules.ruleset.skills.find(s => s.id === id)
  if (skill) return skill.name
  return rules.ruleset.proficiencyNames[id] ?? readable(id)
}
const readable = (id: string) => local(id).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

// Which classes a character could take at a given level (for the builder).
export function classOptionsAt(build: Build, rules: Rules, levelIndex: number): { id: string; name: string; disabled?: string }[] {
  const before = { ...build, levels: build.levels.slice(0, levelIndex) }
  const sheet = resolve(before, rules)
  const have = new Set(sheet.classLevels.map(c => c.id))
  const score = (a: Ability) => sheet.abilities[a].score
  const meets = (req: ClassDef['multiclass']['prereq']) =>
    Object.entries(req.all ?? {}).every(([a, min]) => score(a as Ability) >= (min ?? 0)) &&
    (!req.any?.length || req.any.some(o => Object.entries(o).every(([a, min]) => score(a as Ability) >= (min ?? 0))))
  return [...rules.classes.values()].map(c => {
    if (levelIndex === 0 || have.has(c.id)) return { id: c.id, name: c.name }
    const blockers = [c, ...[...have].map(id => rules.classes.get(id)!)].filter(x => !meets(x.multiclass.prereq))
    return blockers.length
      ? { id: c.id, name: c.name, disabled: `Multiclassing needs ${blockers.map(b => prereqText(b)).join(' and ')}` }
      : { id: c.id, name: c.name }
  })
}

// The build without spell picks for classes it no longer casts with: a class
// changed away from, or a casting subclass (Eldritch Knight) swapped out or
// levelled below. Returns the same object when nothing was dropped.
export function dropUnusedSpells(build: Build, rules: Rules): Build {
  const casts = new Set<string>()
  for (const lv of build.levels ?? []) {
    const cls = rules.classes.get(lv.class)
    if (!cls) continue
    if (cls.spellcasting) casts.add(cls.id)
    for (const id of lv.choices?.subclass ?? []) if (rules.subclasses.get(id)?.spellcasting) casts.add(cls.id)
  }
  const all = Object.entries(build.spells ?? {})
  const kept = all.filter(([cid]) => casts.has(cid))
  return kept.length === all.length ? build : { ...build, spells: Object.fromEntries(kept) }
}

function prereqText(c: ClassDef): string {
  const all = Object.entries(c.multiclass.prereq.all ?? {}).map(([a, n]) => `${a.toUpperCase()} ${n}`)
  const any = (c.multiclass.prereq.any ?? []).map(o => Object.entries(o).map(([a, n]) => `${a.toUpperCase()} ${n}`).join(' & '))
  return `${c.name}: ${[...all, ...(any.length ? [any.join(' or ')] : [])].join(', ')}`
}
