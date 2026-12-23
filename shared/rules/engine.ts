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
  type FeatCategory, type Feature, type Grant, type OptionalFeatureDef, type Option, type PackDef, type RulesetBundle, type RulesetDef, type SpeciesDef,
  type SpellDef, type SubclassDef, type Choice, type NamedChoice, type Source, type SpellcastingDef,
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
  // Optional class features in play that replace something: the player
  // chooses whether to take each (OptionalFeatureDef).
  swaps: Map<string, OptionalFeatureDef>
}

export interface RulesSource { id: string; name: string; on: boolean; counts: Record<string, number>; ids: string[] }

// Books that can't be switched off: the SRD every list is built on, and the
// campaign's own custom spells.
export const ALWAYS_ON_BOOKS = new Set(['SRD', 'CUSTOM'])

const byId = <T extends { id: string }>(list: T[] = []) => new Map(list.map(x => [x.id, x]))

// `sourcesOff`: book ids the DM turned off for this campaign (see PackDef).
// `removedSpells`: spell ids the DM took out of this campaign's list;
// `removedSubclasses`: the same for single subclasses.
export function loadRules(base: RulesetBundle, packs: PackDef[] = [], opts: { sourcesOff?: string[]; removedSpells?: string[]; removedSubclasses?: string[] } = {}): Rules {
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
    swaps: new Map(),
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
    // Counts an entry under its books; false when it's left out, which is only
    // when every book it's printed in is off.
    const inPlay = (x: { id: string; name: string; source?: Source }, kind: string) => {
      const ids = sourceIds(x.source)
      for (const id of ids) {
        const book = books.get(id)
        // Once each: one option can sit on several lists (a fighting style).
        if (book && !book.ids.includes(x.id)) { book.counts[kind] = (book.counts[kind] ?? 0) + 1; book.ids.push(x.id) }
      }
      if (ids.length && ids.every(id => off.has(id))) {
        rules.turnedOff.set(x.id, { name: x.name, book: ids.map(id => books.get(id)?.name ?? id).join(' and ') })
        return false
      }
      return true
    }
    const add = <T extends { id: string; name: string; source?: Source }>(target: Map<string, T>, list: T[] = [], kind: string) => {
      for (const x of list) {
        if (target.has(x.id)) continue
        if (!inPlay(x, kind)) continue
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
    // Options for a feature defined elsewhere (a book's invocations).
    for (const [featureId, list] of Object.entries(pack.options ?? {})) {
      if (!Array.isArray(list)) continue
      const keep = list.filter(o => o && typeof o.id === 'string' && inPlay(o, 'options'))
      if (keep.length) addOptions(rules, featureId, keep)
    }
    // Spells added to a class's list (Tasha's expanded spell lists). Copies,
    // like the options: the spell objects are shared too.
    for (const e of Array.isArray(pack.classSpells) ? pack.classSpells : []) {
      if (!e || typeof e.class !== 'string' || !Array.isArray(e.spells)) continue
      const ids = sourceIds(e.source)
      for (const id of ids) {
        const book = books.get(id)
        if (book) book.counts.classSpells = (book.counts.classSpells ?? 0) + e.spells.length
      }
      if (ids.length && ids.every(id => off.has(id))) continue
      for (const sid of e.spells) {
        const sp = rules.spells.get(sid)
        if (sp && !sp.classes.includes(e.class)) rules.spells.set(sid, { ...sp, classes: [...sp.classes, e.class] })
      }
    }
    // Optional class features: copies of the class (or subclass) with them in.
    for (const e of Array.isArray(pack.optionalFeatures) ? pack.optionalFeatures : []) {
      if (!e || typeof e.id !== 'string' || !e.levels || !e.features || !inPlay(e, 'optionalFeatures')) continue
      const cls = rules.classes.get(e.class)
      const sub = e.subclass ? rules.subclasses.get(e.subclass) : undefined
      if (!cls || (e.subclass && !sub)) continue
      const merge = (levels: Record<string, string[]>) => {
        const out = { ...levels }
        for (const [lvl, ids] of Object.entries(e.levels)) out[lvl] = [...(out[lvl] ?? []), ...ids.filter(id => !(out[lvl] ?? []).includes(id))]
        return out
      }
      if (sub) rules.subclasses.set(sub.id, { ...sub, levels: merge(sub.levels), features: { ...sub.features, ...e.features } })
      else rules.classes.set(cls.id, { ...cls, levels: merge(cls.levels), features: { ...cls.features, ...e.features } })
      if (e.counters) {
        const now = rules.classes.get(cls.id)!
        rules.classes.set(cls.id, { ...now, counters: { ...now.counters, ...e.counters } })
      }
      if (e.replaces?.length || e.replacesNamed?.length) rules.swaps.set(e.id, e)
    }
    for (const [id, name] of Object.entries(pack.proficiencyNames ?? {})) {
      if (typeof name === 'string' && !rules.ruleset.proficiencyNames[id]) rules.ruleset.proficiencyNames[id] = name
    }
  }
  // A subclass taken out is only marked: it can't be picked, but a
  // feat that borrows its options (Martial Adept, the Battle Master's)
  // still finds them.
  for (const id of opts.removedSubclasses ?? []) {
    const s = rules.subclasses.get(id)
    if (s) rules.turnedOff.set(id, { name: s.name, book: '', removed: true })
  }
  rules.sources = [...books.values()]
  return rules
}

// The class or subclass feature, or the feat, with an option choice of its own
// (a list, not a borrowed one): its choice, its name, and how to put a changed
// copy of that choice back. Undefined for anything else (a species trait).
function optionFeature(rules: Pick<Rules, 'classes' | 'subclasses' | 'feats'>, featureId: string) {
  const own = (c: Choice | undefined): c is Choice => c?.kind === 'option' && !!c.options?.length
  for (const cls of rules.classes.values()) {
    const f = cls.features?.[featureId]
    if (f) return own(f.choice) ? { name: f.name, choice: f.choice, put: (r: Rules, choice: Choice) => { r.classes.set(cls.id, { ...cls, features: { ...cls.features, [featureId]: { ...f, choice } } }) } } : undefined
  }
  for (const sub of rules.subclasses.values()) {
    const f = sub.features?.[featureId]
    if (f) return own(f.choice) ? { name: f.name, choice: f.choice, put: (r: Rules, choice: Choice) => { r.subclasses.set(sub.id, { ...sub, features: { ...sub.features, [featureId]: { ...f, choice } } }) } } : undefined
  }
  const ft = rules.feats.get(featureId)
  if (ft) return own(ft.choice) ? { name: ft.name, choice: ft.choice, put: (r: Rules, choice: Choice) => { r.feats.set(ft.id, { ...ft, choice }) } } : undefined
  return undefined
}

// A pack's options joined to a feature's (or feat's) list, on copies: the
// ruleset's own objects are shared by every loadRules call, so they're never
// changed. Options already there by id are skipped. The list is sorted by the
// level the option needs, then by name, as the books order invocations, so the
// new ones don't trail at the end.
function addOptions(rules: Rules, featureId: string, extra: Option[]) {
  const found = optionFeature(rules, featureId)
  if (!found) return
  const have = new Set(found.choice.options!.map(o => o.id))
  const add = extra.filter(o => !have.has(o.id) && have.add(o.id))
  if (!add.length) return
  const options = [...found.choice.options!, ...add]
    .sort((a, b) => (a.prereq?.level ?? 0) - (b.prereq?.level ?? 0) || a.name.localeCompare(b.name))
  found.put(rules, { ...found.choice, options })
}

const CHOICE_KINDS = new Set<ChoiceKind>(['option', 'asi', 'feat', 'skill', 'expertise', 'spell', 'abilityBonus', 'proficiency'])
// Features a second class can't give again when multiclassing (2014; in 2024
// you have both and choose which to use).
const ONCE_ONLY_FEATURES = new Set(['Unarmored Defense'])

const GRANT_TYPES = new Set<string>(['action', 'proficiency', 'hpPerLevel', 'hp', 'speed', 'extraAttack', 'halfProficiency', 'spell', 'ability', 'castingAbility', 'resource'])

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
    // A class whose book is off is known, just not in play (a Home Brew
    // subclass for a pack's class while that book is off).
    if (!rules.classes.has(s.class) && !rules.turnedOff?.has(s.class) && !(pack.classes ?? []).some(c => c.id === s.class)) out.push(`subclass "${s.id}": unknown class "${s.class}"`)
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
    if (s.parent && !rules.species.has(s.parent) && !rules.turnedOff?.has(s.parent) && !(pack.species ?? []).some(x => x.id === s.parent)) out.push(`species "${s.id}": unknown parent "${s.parent}"`)
    for (const f of s.features ?? []) { needText('trait', `${s.id} › ${f.id}`, f.name, f.desc); checkChoice(`${s.name} › ${f.name}`, f.choice) }
  }
  for (const b of pack.backgrounds ?? []) {
    if (!checkId('background', b.id)) continue
    needText('background', b.id, b.name, '')
    if (rules.ruleset.edition === '2024') {
      for (const a of b.abilities ?? []) if (!ABILITIES.includes(a)) out.push(`background "${b.id}": "${a}" isn't an ability (str…cha)`)
      const feat = b.feat?.id
      if (feat && !rules.feats.has(feat) && !rules.turnedOff?.has(feat) && !(pack.feats ?? []).some(f => f.id === feat)) out.push(`background "${b.id}": unknown feat "${feat}"`)
    } else if (!b.feature) out.push(`background "${b.id}" needs a feature`)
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
  // Options for another feature: it must already list options of its own, and a
  // prerequisite option must exist (in the ruleset, a loaded pack or this one).
  const added = pack.options && typeof pack.options === 'object' && !Array.isArray(pack.options) ? pack.options : {}
  if (pack.options != null && added !== pack.options) out.push('"options" must be an object: feature id -> a list of options')
  const addedIds = new Set(Object.values(added).flatMap(l => (Array.isArray(l) ? l : []).map(o => o?.id)))
  const seenOptions = new Set<string>()
  for (const [featureId, list] of Object.entries(added)) {
    const target = optionFeature(lookup(), featureId)
    if (!target) out.push(`options "${featureId}": not a class or subclass feature, or a feat, with options of its own`)
    if (!Array.isArray(list)) { out.push(`options "${featureId}": must be a list of options`); continue }
    const where = `options for ${target?.name ?? featureId}`
    const inThisList = new Set<string>()
    for (const o of list) {
      if (!o || typeof o !== 'object') continue
      // One option may sit on several lists (a fighting style on the fighter's,
      // paladin's and ranger's): checked the first time, never twice in a list.
      if (inThisList.has(o.id)) { out.push(`${where}: "${o.id}" is listed twice`); continue }
      inThisList.add(o.id)
      if (seenOptions.has(o.id)) continue
      seenOptions.add(o.id)
      if (!checkId('option', o.id)) continue
      needText('option', o.id, o.name, o.desc)
      checkGrants(`${where} › ${o.name}`, o.grants)
      checkChoice(`${where} › ${o.name}`, o.choice)
      checkNamed(`${where} › ${o.name}`, o.choices)
      if (o.prereq?.spell && !spellKnown(o.prereq.spell)) out.push(`${where} › ${o.name}: unknown prerequisite spell "${o.prereq.spell}"`)
      const needs = o.prereq?.option
      if (needs && !addedIds.has(needs) && !findFeature(lookup() as Rules, needs)) out.push(`${where} › ${o.name}: unknown prerequisite option "${needs}"`)
    }
  }
  // Spells added to class lists: a known class and known spells.
  if (pack.classSpells != null && !Array.isArray(pack.classSpells)) out.push('"classSpells" must be a list of { class, source, spells }')
  for (const e of Array.isArray(pack.classSpells) ? pack.classSpells : []) {
    const cls = typeof e?.class === 'string' ? e.class : ''
    if (!rules.classes.has(cls) && !(pack.classes ?? []).some(c => c.id === cls)) out.push(`classSpells: unknown class "${String(e?.class)}"`)
    if (!Array.isArray(e?.spells)) { out.push(`classSpells for "${cls}": "spells" must be a list of spell ids`); continue }
    for (const sid of e.spells) if (!spellKnown(sid)) out.push(`classSpells for "${cls}": unknown spell "${sid}"`)
  }
  if (pack.optionalFeatures != null && !Array.isArray(pack.optionalFeatures)) out.push('"optionalFeatures" must be a list')
  for (const e of Array.isArray(pack.optionalFeatures) ? pack.optionalFeatures : []) {
    if (!checkId('optional feature', e?.id)) continue
    needText('optional feature', e.id, e.name, '')
    const cls = rules.classes.get(e.class) ?? (pack.classes ?? []).find(c => c.id === e.class)
    const sub = e.subclass ? rules.subclasses.get(e.subclass) ?? (pack.subclasses ?? []).find(s => s.id === e.subclass) : undefined
    if (!cls) { out.push(`optional feature "${e.id}": unknown class "${String(e.class)}"`); continue }
    if (e.subclass && !sub) { out.push(`optional feature "${e.id}": unknown subclass "${e.subclass}"`); continue }
    if (sub && sub.class !== cls.id) out.push(`optional feature "${e.id}": ${sub.name} isn't a ${cls.name} subclass`)
    if (!e.levels || !e.features || !Object.keys(e.levels).length) { out.push(`optional feature "${e.id}" needs "levels" and "features"`); continue }
    checkFeatures(e.name, e.levels, e.features)
    for (const id of Object.keys(e.features)) if (id !== e.features[id]?.id || !id.startsWith(ns)) out.push(`optional feature "${e.id}": feature "${id}" must have an id starting "${ns}"`)
    const own = { ...cls.features, ...(sub?.features ?? {}) }
    for (const id of e.replaces ?? []) if (!own[id]) out.push(`optional feature "${e.id}": replaces "${id}", which ${sub ? `neither ${cls.name} nor ${sub.name}` : cls.name} has`)
    for (const [k, row] of Object.entries(e.counters ?? {})) if (!Array.isArray(row) || row.length !== 20 || !row.every(n => typeof n === 'number')) out.push(`optional feature "${e.id}": counter "${k}" needs 20 numbers`)
  }
  // Books: every "source" must be one the pack names, so the DM can switch it.
  const books = pack.sources ?? {}
  const tagged: [string, { id: string; source?: Source }[] | undefined][] = [
    ['class', pack.classes], ['subclass', pack.subclasses], ['species', pack.species],
    ['background', pack.backgrounds], ['feat', pack.feats], ['spell', pack.spells],
    ['option', Object.values(added).flatMap(l => (Array.isArray(l) ? l : []))],
    ['classSpells', (Array.isArray(pack.classSpells) ? pack.classSpells : []).map(e => ({ id: String(e?.class), source: e?.source }))],
    ['optional feature', Array.isArray(pack.optionalFeatures) ? pack.optionalFeatures : []],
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
// `group`: a heading to list it under ("Origin feats").
export interface ChoiceOption { id: string; name: string; desc?: string; disabled?: string; group?: string }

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
  // You already have too much of the list to fill the pick, so it was opened up
  // to every skill (or tool, or language).
  widened?: boolean
  // Why there's nothing to pick from, when the character can do something
  // about it (Agonizing Blast before any cantrip that deals damage).
  empty?: string
  // May be left empty (swapping a spell). Half made still counts as open.
  optional?: boolean
  // Each pick is +1 to an ability, and one of them may be picked twice for +2
  // (a 2024 background's three points).
  spread?: boolean
  // A class's spell picks at this level (keys in LEVEL_SPELL_KEYS).
  spells?: LevelSpellPick
}

// Where a level keeps its class spell picks (in BuildLevel.choices). A swap is
// stored as [the spell given up, the spell taken instead].
export const LEVEL_SPELL_KEYS = { cantrips: 'class-cantrips', spells: 'class-spells', swap: 'class-swap', cantripSwap: 'class-cantrip-swap' } as const
const LEVEL_SPELL_KEY_SET = new Set<string>(Object.values(LEVEL_SPELL_KEYS))

// One of a class's spell picks at one level: the cantrips and spells that
// level adds (known, or written into a wizard's spellbook), or the swap a
// known-spells caster may make on gaining a level.
export interface LevelSpellPick {
  classId: string
  className: string                 // the caster: "Bard", "Eldritch Knight"
  // cantripSwap: 2024 lets a class trade a cantrip too.
  part: 'cantrips' | 'spells' | 'swap' | 'cantripSwap'
  mode: 'known' | 'prepared' | 'spellbook'
  classLevel: number
  maxSpellLevel: number             // the highest spell level learnable at this class level
  options: SpellRef[]               // what can be picked (for a swap: what can come in)
  known?: SpellRef[]                // the class's spells (1st level and up) known before this level; for a swap, any of them can go
  knownCantrips?: SpellRef[]        // the class's cantrips known before this level
  // When the next spell level opens: "3rd-level spells at bard 5".
  next?: { spellLevel: number; classLevel: number; at: string }   // at: "bard 5", "fighter 7"
  // Picks here that a feature also gives, so they should be unticked.
  doubled: FeatureSpellRef[]
  // Options that are on the list only through the subclass (a warlock
  // patron's expanded spells): spell id -> the subclass's name.
  added?: Record<string, string>
  note?: string                     // what this level gives, in words
  // Eldritch Knight, Arcane Trickster: spells of 1st level and up must be of
  // `schools`; `offSchoolRoom` more from other schools fit in this pick.
  schools?: string[]
  offSchoolRoom?: number
}

// A choice is made: picked in full, an ASI's two +1s or one feat, or an
// optional one left alone.
export function choiceDone(c: PendingChoice): boolean {
  if (c.optional && c.selected.length === 0) return true
  return c.kind === 'asi'
    ? c.selected.length === 2 || (c.selected.length === 1 && c.selected[0].startsWith('feat:'))
    : c.selected.length >= c.pick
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
  // A spell the level gives (a subclass's spell at its class level).
  spell?: string
  // That spell only joins the class's list (a warlock patron's expanded
  // spells): it's there to pick, not learned yet.
  listOnly?: boolean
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
  // Spells the subclass adds to the class's list so far (a warlock patron's):
  // there to pick, not known until picked.
  added?: { from: string; spells: SpellRef[] }
  // How this class may change its spells, in words, without the class name:
  // a swap on gaining a level (known spells), a new list after a long rest
  // (prepared casters, a wizard's prepared spells), and the cantrips.
  replaceRule: string
  // Class picks: spell id -> the character level it was learned or swapped in at.
  learnedAt: Record<string, number>
  // Wizard: spells copied into the book in play, in the places the DM allowed.
  copied?: SpellRef[]
}
export interface FeatureSpellRef extends SpellRef { source: string }

export interface Sheet {
  edition?: '2024'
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
  // Why the slots are what they are, a sentence each: which table, the
  // multiclass caster level sum, Pact Magic kept apart. Empty with no slots.
  slotsExplained: string[]
  // Rages, sorcery points, ki, Channel Divinity, Lay on Hands… at the current level.
  resources: SheetResource[]
  // For a wizard `spells` is the whole spellbook, `spellbook` is set, and
  // `prepared` is the part prepared today (absent until some are picked).
  spells: {
    source: string; cantrips: SpellRef[]; spells: SpellRef[]; always: SpellRef[]; spellbook?: boolean; prepared?: SpellRef[]
    // In a class's list: the feature that taught a spell (Light Domain's
    // Bonus Cantrip, Eyes of the Dark). Spell id -> feature name.
    from?: Record<string, string>
    // How a spell is cast besides the usual way, in a few words: "1/long
    // rest", "only as a ritual", "for 2 ki", "also 1/long rest without a slot".
    notes?: Record<string, string>
    // Spells of a trait or feat whose casting ability was chosen with it (2024).
    casting?: { ability: Ability; saveDc: number; attackBonus: number }
  }[]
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
  // What a trait, background, feat or feature gives only from a later
  // character level on (a tiefling's Hellish Rebuke at 3rd, Eyes of the Dark's
  // darkness at 3rd), past and still to come. The timeline lists each at its
  // level; the preview lists the ones ahead.
  unlocks: { level: number; feature: ResolvedFeature }[]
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
  // Spell slots and pact slots once this level is taken, as Sheet.slots and
  // Sheet.pact would be for a character of this level. The level before's
  // entry shows what this one added.
  slots: number[]
  pact: { count: number; level: number } | null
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
  // A build saved before spells were picked level by level: its lists are
  // shared out over its levels first, so it reads like any other.
  build = spellsToLevels(build, rules)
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
  // `level`: the character level the grant came with (a class or subclass
  // feature, an option or feat picked then); none for species and background.
  const grantsFrom: { grant: Grant; source: string; classId?: string; feature: string; level?: number }[] = []
  let grantLevel: number | undefined
  const proficient = new Set<string>()        // proficiency ids: skill:x, armor:x…
  const expertise = new Set<string>()          // skill ids
  const known = new Map<string, string>()      // spell id -> the feature or trait it came from
  // The character level a known feature spell counts from: a class spell
  // picked before a later feat gives the same spell (misty step learned at 3,
  // Fey Touched at 4) stays a fair pick.
  const knownAt = new Map<string, number>()
  // Where a known feature spell came from: the class whose feature gave it
  // (none for species, background and feats), the feature, its note or text.
  const knownInfo = new Map<string, { classId?: string; feature?: string; desc?: string; note?: string; feat: boolean }>()
  const chosenOptions = new Set<string>()      // option ids picked anywhere (prerequisites, no repeats)
  const replaced = new Set<string>()
  // Spells a feature's spell choice picked (Pact of the Tome, a High Elf's
  // cantrip): a class pick at any level can't take them too.
  const choiceKnown = new Set<string>()
  // Cantrips and spells your classes know for good (or until swapped out). A
  // feature's spell choice can't take one of them: you'd know it twice. A
  // prepared caster's list changes every day, so a feature's choice still
  // offers those, marked: the feature wins, and the prepared pick is the one
  // to change. Leftover picks for a class that no longer casts don't count.
  const classHeld = classSpellsHeld(build, rules)
  const classPicked = new Set([...classSpellLists(build, rules).values()].flatMap(p => [...p.cantrips, ...p.spells]))
  const R = rules.ruleset
  const e24 = R.edition === '2024'
  const lvlText = (n: number) => spellLevelText(R, n)
  // Wizard spells a feature puts in the spellbook (Evocation Savant), and ones
  // in it that are always prepared (Spell Mastery): class id -> spell id -> feature.
  const intoBook = new Map<string, Map<string, string>>()
  const bookAlways = new Map<string, Map<string, string>>()
  // What a trait's or feat's spells are cast with, by what they're listed under.
  const castWith = new Map<string, Ability>()
  // The feat the background brings (2024), so a species' feat doesn't repeat it.
  const bgFeat = rules.backgrounds.get(build.background ?? '')?.feat
  const groupPicks = new Map<string, Set<string>>()   // Choice.group -> picks so far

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
  // Increases that may go past 20, each up to its own maximum.
  const over: Record<Ability, { n: number; max: number }[]> = { str: [], dex: [], con: [], int: [], wis: [], cha: [] }
  const addBonus = (a: Ability, n: number, label: string, max = 20) => {
    if (!ABILITIES.includes(a) || !n) return
    if (max > 20) over[a].push({ n, max })
    else bonus[a] += n
    const same = bonusParts[a].find(p => p.label === label)
    if (same) same.value += n
    else bonusParts[a].push({ label, value: n })
  }
  const scoreNow = (a: Ability) => base[a] + bonus[a] + over[a].reduce((t, x) => t + x.n, 0)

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
  // The same for a feature's list, with what was picked along with it (2024):
  // "Agonizing Blast (Eldritch Blast)".
  const chosenName = (c: Choice | undefined, id: string, storeOf?: (key: string) => string[] | undefined) => {
    const name = optionName(c, id)
    const opt = e24 && storeOf ? choiceOptions(rules, c).find(o => o.id === id) : undefined
    if (!opt) return name
    const more = [
      ...(opt.choice ? (storeOf!(opt.id) ?? []).map(x => optionName(opt.choice, x)) : []),
      ...(opt.choices ?? []).flatMap(n => (storeOf!(`${opt.id}:${n.id}`) ?? []).map(x => optionName(n, x))),
    ]
    return more.length ? `${name} (${more.join(', ')})` : name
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
    castFor?: string      // what a casting ability picked here is for
    settled?: boolean     // the answer is fixed (a background's feat): no question
  }
  const handleChoice = (
    f: Feature, choice: Choice, scope: PendingChoice['scope'], key: string, stored: string[] | undefined,
    source: string, ctx: ChoiceCtx,
  ) => {
    let pick = ctx.pick ?? (choice.pickProf ? R.proficiencyBonus[Math.min(20, Math.max(1, build.levels?.length ?? 1)) - 1] : choice.pick)
    const selected = (stored ?? []).filter(s => typeof s === 'string')
    // A class cantrip or spell you know when this choice is made, or learn later.
    const heldAt = (id: string) => {
      const h = choice.kind === 'spell' ? classHeld.get(id) : undefined
      return h && (h.until == null || h.until > (ctx.level ?? 1)) ? h : undefined
    }
    // Nothing is offered twice: an option, skill or spell you already have from
    // an earlier level (or another feature) isn't on the list again.
    let options: ChoiceOption[] = []
    let pool: string[] | undefined
    // A proficiency you'd get twice is swapped for another of the same kind, so
    // a list that can no longer fill the pick (the background gave its skills)
    // opens up to all of them. A species choice looks ahead to the background.
    const later = new Set(scope === 'species' ? rules.backgrounds.get(build.background ?? '')?.proficiencies : [])
    let widened = false
    let emptyNote: string | undefined
    const widen = (from: string[], every: string[], prefix = ''): string[] => {
      const free = (ids: string[]) => ids.filter(id => !hasProf(prefix + id) && !later.has(prefix + id)).length
      const all = [...new Set([...from, ...every])]
      if (free(from) >= pick || free(all) === free(from)) return from
      widened = true
      return all
    }
    if (choice.kind === 'option') {
      options = optionsOf(choice, ctx)
        .filter(o => optionAllowed(o, ctx.classLevel ?? 0) && !chosenOptions.has(o.id) && !(scope === 'species' && o.id === bgFeat?.option))
        .map(o => ({ id: o.id, name: o.name, desc: o.desc }))
    } else if (choice.kind === 'skill') {
      const every = R.skills.map(s => s.id)
      pool = choice.from?.length ? (choice.orExpertise ? choice.from : widen(choice.from, every, 'skill:')) : every
      options = pool.filter(id => !hasProf(`skill:${id}`) || (choice.orExpertise && !expertise.has(id)))
        .map(id => ({ id, name: R.skills.find(s => s.id === id)?.name ?? id, ...(hasProf(`skill:${id}`) ? { desc: 'You have this skill: picking it gives Expertise.' } : {}) }))
    } else if (choice.kind === 'expertise') {
      const pool = choice.from?.length ? choice.from : R.skills.map(s => s.id)
      options = pool.filter(id => hasProf(`skill:${id}`) && !expertise.has(id))
        .map(id => ({ id, name: R.skills.find(s => s.id === id)?.name ?? id }))
      // Scholar (2024) lists six skills; someone who took up wizard later may
      // have none of them, and then there's nothing to pick.
      if (e24) pick = Math.min(pick, options.length)
      if (!pick && !selected.length) return
    } else if (choice.kind === 'spell' && choice.filter?.mine) {
      // What the class already has at this level: its cantrips, or its spellbook.
      const flt = choice.filter
      const taken = choice.group ? groupPicks.get(choice.group) : undefined
      const here = ctx.level ?? 1
      const ids = new Set([...classHeld].filter(([, h]) => h.classId === ctx.classId && h.at <= here && (h.until == null || h.until > here)).map(([id]) => id))
      for (const id of intoBook.get(ctx.classId ?? '')?.keys() ?? []) ids.add(id)
      options = [...ids].map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s)
        .filter(s => spellFits(s, flt) && !taken?.has(s.id) && !bookAlways.get(ctx.classId ?? '')?.has(s.id))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
        .map(s => ({ id: s.id, name: s.name, desc: s.level === 0 ? 'Cantrip' : `Level ${s.level}` }))
      const cls = rules.classes.get(ctx.classId ?? '')?.name.toLowerCase() ?? ''
      if (!options.length) emptyNote = flt.level === 0
        ? `It works with a ${cls} cantrip that ${flt.attack ? 'has an attack roll and ' : ''}deals damage${flt.reach ? ' from 10 feet or more' : ''}, and you have none ${taken?.size ? 'left' : 'yet'}. Pick one among your cantrips, or take something else instead.`
        : 'Nothing in your spellbook fits it yet.'
    } else if (choice.kind === 'spell') {
      const flt = choice.filter ?? {}
      const cap = flt.castable ? maxSpellLevelAt(ctx.classId ? rules.classes.get(ctx.classId) : undefined, ctx.classLevel ?? 1, ctx.classId ? subclassOf.get(ctx.classId) : undefined) : null
      const schools = flt.school?.length ? new Set(flt.school.map(s => s.toLowerCase())) : null
      const pool = choice.from?.length
        ? choice.from.map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s)
        : [...rules.spells.values()].filter(s =>
            (!flt.class || s.classes.includes(flt.class)) &&
            (!flt.classes?.length || flt.classes.some(c => s.classes.includes(c))) &&
            (!schools || schools.has(s.school.toLowerCase())) &&
            spellFits(s, flt) &&
            (cap == null || s.level <= cap))
      options = pool.filter(s => !known.has(s.id))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
        .map(s => {
          const held = heldAt(s.id)
          return {
            id: s.id, name: s.name,
            desc: (s.level === 0 ? 'Cantrip' : `Level ${s.level}`) + (!held && classPicked.has(s.id) ? ' · already one of your class spells (swap that one out)' : ''),
            ...(held ? { disabled: `Already your ${held.what}` } : {}),
          }
        })
    } else if (choice.kind === 'abilityBonus') {
      options = (choice.from?.length ? choice.from : ABILITIES).map(a => ({ id: a, name: ABILITY_NAMES[a as Ability] ?? a }))
    } else if (choice.kind === 'proficiency') {
      const languages = R.languages.map(l => `language:${l.id}`)
      pool = !choice.from?.length ? languages
        : choice.from.every(id => id.startsWith('language:')) ? widen(choice.from, languages)
        : choice.from.every(id => id.startsWith('tool:')) ? widen(choice.from, Object.keys(R.proficiencyNames).filter(id => id.startsWith('tool:')))
        : choice.from
      options = pool.filter(id => !hasProf(id))
        .map(id => ({ id, name: R.proficiencyNames[id] ?? local(id) }))
    } else if (choice.kind === 'asi' || choice.kind === 'feat') {
      // A feat choice (Variant Human) offers only the feats; one with a category
      // (a fighting style) only those, and the choices beside them.
      const feats: ChoiceOption[] = [...rules.feats.values()].filter(ft => !choice.category || ft.category === choice.category).map(ft => ({
        id: `feat:${ft.id}`, name: choice.category ? ft.name : `Feat: ${ft.name}`, desc: featPrereqText(ft, rules) || undefined,
        disabled: scope === 'species' && bgFeat?.id === ft.id && !ft.repeatable ? 'Your background gives it' : featUsedUp(ft) ? 'You already have it' : ctx.level ? featBlocked(ft, ctx.level) ?? undefined : undefined,
        ...(ft.category && !choice.category ? { group: FEAT_CATEGORY_NAMES[ft.category] } : {}),
      }))
      // A species' feat is taken at 1st level: its prerequisites wait until that
      // level's class has given its proficiencies and spells.
      if (!ctx.level) afterFirstLevel.push(() => {
        for (const o of feats) { const ft = rules.feats.get(o.id.slice(5)); if (ft && !o.disabled) o.disabled = featBlocked(ft, 1) ?? undefined }
      })
      options = [
        ...(choice.kind === 'asi' ? ABILITIES.map(a => ({ id: a, name: ABILITY_NAMES[a] })) : []),
        ...feats,
        ...(choice.kind === 'feat' ? choice.options ?? [] : []).map(o => ({ id: o.id, name: o.name, desc: o.desc })),
      ]
    }

    const title = choice.kind === 'asi' ? (e24 ? f.name : 'Ability Score Improvement') : f.name
    if (!ctx.settled) {
      choices.push({ scope, level: ctx.level, key, title, kind: choice.kind, pick: choice.kind === 'asi' ? 2 : pick, options, selected, source,
        ...(pool ? { pool } : {}), ...(widened ? { widened } : {}), ...(emptyNote ? { empty: emptyNote } : {}), ...(choice.spread ? { spread: true } : {}) })
    }

    // Apply and check.
    const legal = new Set(options.filter(o => !o.disabled).map(o => o.id))
    const where = ctx.level ? `Level ${ctx.level}, ${title}` : `${source}, ${title}`
    const beside = choice.kind === 'feat' && selected.length > 0 && selected.every(s => choice.options?.some(o => o.id === s))
    if ((choice.kind === 'asi' || choice.kind === 'feat') && !beside) {
      const feat = selected.find(s => s.startsWith('feat:'))
      // Where the feat came from on the sheet: the level, or the species.
      const featOrigin = ctx.level ? `Feat (level ${ctx.level})` : `Feat (${source})`
      if (feat) {
        const ft = rules.feats.get(feat.slice(5))
        if (!ft) problems.push(`${where}: ${gone(feat.slice(5), 'unknown feat')}.`)
        else if (selected.length > 1) problems.push(choice.kind === 'feat' ? `${where}: pick one feat.` : `${where}: a feat replaces the whole ability score increase.`)
        else {
          if (featUsedUp(ft)) problems.push(`${where}: you already took ${ft.name} at an earlier level.`)
          if (scope === 'species' && bgFeat?.id === ft.id && !ft.repeatable) problems.push(`${where}: your background already gives you ${ft.name}; pick another feat.`)
          const checkPrereq = () => {
            const blocked = featBlocked(ft, ctx.level ?? 1)
            if (blocked) problems.push(`${where}: ${ft.name} — ${blocked.charAt(0).toLowerCase()}${blocked.slice(1)}.`)
          }
          if (ctx.level) checkPrereq(); else afterFirstLevel.push(checkPrereq)
          takeFeat(ft, scope, `${key}:feat`, featOrigin, ctx)
        }
      } else if (choice.kind === 'feat') {
        for (const s of selected) problems.push(`${where}: "${optionName(choice, s)}" isn't a feat.`)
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
    if (choice.spread) {
      for (const a of new Set(selected)) if (selected.filter(x => x === a).length > 2) problems.push(`${where}: ${optionName(choice, a)} can go up by 2 at most.`)
    } else if (new Set(selected).size !== selected.length) problems.push(`${where}: the same option is picked twice.`)
    for (const s of selected) {
      if (legal.has(s)) continue
      const name = optionName(choice, s)
      if (choice.kind === 'option' && chosenOptions.has(s)) problems.push(`${where}: you already have ${name} from an earlier level.`)
      else if (choice.kind === 'option' && rules.turnedOff.has(s)) problems.push(`${where}: ${gone(s, '')}.`)
      else if (choice.kind === 'spell' && known.has(s)) problems.push(`${where}: you already know ${name} (${known.get(s)}).`)
      else if (heldAt(s)) problems.push(`${where}: ${name} is already your ${heldAt(s)!.what}; pick another.`)
      else if ((choice.kind === 'skill' && proficient.has(`skill:${s}`)) || (choice.kind === 'proficiency' && proficient.has(s))) {
        problems.push(`${where}: you're already proficient in ${name}.`)
      } else if (choice.kind === 'expertise' && expertise.has(s)) problems.push(`${where}: you already have expertise in ${name}.`)
      else problems.push(`${where}: "${name}" isn't an allowed choice here.`)
    }
    const bonusLabel = ctx.bonusLabel ?? (source === f.name || source.endsWith(f.name) ? source : `${source} · ${f.name}`)
    for (const s of selected) {
      if (choice.kind === 'skill') {
        if (choice.orExpertise && hasProf(`skill:${s}`)) expertise.add(s)
        proficient.add(`skill:${s}`)
      }
      else if (choice.kind === 'expertise') expertise.add(s)
      else if (choice.kind === 'proficiency') proficient.add(s)
      else if (choice.kind === 'abilityBonus') addBonus(s as Ability, choice.amount ?? 1, bonusLabel, choice.max)
      else if (choice.kind === 'spell' && choice.filter?.mine) {
        if (choice.group) (groupPicks.get(choice.group) ?? groupPicks.set(choice.group, new Set()).get(choice.group)!).add(s)
        if (choice.prepares && ctx.classId) (bookAlways.get(ctx.classId) ?? bookAlways.set(ctx.classId, new Map()).get(ctx.classId)!).set(s, ctx.spellFrom ?? f.name)
      }
      else if (choice.kind === 'spell') {
        // One a class already knows stays that class's (the pick is flagged above).
        if (!known.has(s) && !heldAt(s)) {
          known.set(s, ctx.spellFrom ?? f.name)
          knownAt.set(s, ctx.level ?? 1)
          choiceKnown.add(s)
          knownInfo.set(s, { classId: ctx.classId, desc: f.desc, feat: rules.feats.has(f.id) || source.startsWith('Feat') })
          if (choice.toBook && ctx.classId) (intoBook.get(ctx.classId) ?? intoBook.set(ctx.classId, new Map()).get(ctx.classId)!).set(s, ctx.spellFrom ?? f.name)
        }
      }
      else if (choice.kind === 'option' || beside) {
        chosenOptions.add(s)
        const opt = choiceOptions(rules, choice).find(o => o.id === s)
        if (!opt) continue
        const from = opt.spellsAs ?? ctx.spellFrom ?? opt.name
        takeGrants(opt.grants, source, ctx.classId, opt.id, from, bonusLabel, ctx.castFor)
        // Picking this option asks for more (Pact of the Tome: three cantrips;
        // Magic Initiate's Bard list: two cantrips and a 1st-level spell).
        const next: ChoiceCtx = { ...ctx, pick: undefined, settled: undefined, castFor: from, ...(opt.spellsAs ? { spellFrom: opt.spellsAs } : {}) }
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

  // A feat gained: its features, its grants and its own questions, stored under
  // `at` and `at:<choice id>`. `option`: the answer to its choice that comes
  // with it (an Acolyte's Magic Initiate is the cleric's).
  function takeFeat(ft: FeatDef, scope: PendingChoice['scope'], at: string, origin: string, ctx: ChoiceCtx, option?: string) {
    featsTaken.add(ft.id)
    const source = `Feat: ${ft.name}`
    const rf: ResolvedFeature = { id: ft.id, name: ft.name, desc: ft.desc.trim() ? ft.desc : ft.summary ?? '', source: origin }
    features.push(rf)
    takeGrants(ft.grants, source, ctx.classId, ft.id, ft.name)
    const featCtx: ChoiceCtx = { ...ctx, pick: undefined, bonusLabel: source, spellFrom: ft.name, castFor: undefined }
    const chosen: string[] = []
    const ask = (c: Choice, title: string, k: string, fixed?: string[]) => {
      const stored = fixed ?? (ctx.level ? ctx.storeOf?.(k) ?? build.levels[ctx.level - 1]?.choices?.[k] : ctx.storeOf?.(k))
      handleChoice({ id: ft.id, name: title, desc: ft.desc }, c, scope, k, stored, source, fixed ? { ...featCtx, settled: true } : featCtx)
      for (const id of (stored ?? []).filter(s => typeof s === 'string')) chosen.push(chosenName(c, id, ctx.storeOf))
    }
    if (ft.choice) ask(ft.choice, ft.name, at, option ? [option] : undefined)
    for (const c of ft.choices ?? []) ask(c, `${ft.name}: ${c.name}`, `${at}:${c.id}`)
    if (chosen.length) rf.chosen = chosen
  }

  // A feature's, option's or feat's fixed grants: kept for the totals, and the
  // ones that matter right away (known spells, ability increases) applied now.
  function takeGrants(grants: Grant[] | undefined, source: string, classId: string | undefined, feature: string, spellFrom: string, abilityLabel = source, castFor = spellFrom) {
    for (const g of grants ?? []) {
      grantsFrom.push({ grant: g, source, classId, feature, ...(grantLevel ? { level: grantLevel } : {}) })
      noteSpell(g, spellFrom, { classId, feature, feat: rules.feats.has(feature) || source.startsWith('Feat') })
      if (g.type === 'ability') addBonus(g.ability, g.amount, abilityLabel, g.max)
      else if (g.type === 'castingAbility') castWith.set(castFor, g.ability)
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
  // Taken already, and not a feat you can take again: one you can't repeat, or
  // one whose every version you have (Magic Initiate, all three lists).
  const featUsedUp = (ft: FeatDef) => featsTaken.has(ft.id)
    && (!ft.repeatable || [ft.choice, ...(ft.choices ?? [])].some(c => c?.kind === 'option' && !!c.options?.length && c.options.every(o => chosenOptions.has(o.id))))
  // Checks that wait until level 1 is read (a species' feat prerequisites).
  const afterFirstLevel: (() => void)[] = []
  // Optional class features that replace something (Favored Foe for Favored
  // Enemy): whether the player took each. Asked at its lowest level; until
  // answered, the features it would replace stay.
  const swapTaken = new Map<string, boolean>()
  const swappedOut = (classId: string, fid: string, f: Feature, fromSub: boolean) => {
    const own = swapOwning(rules, fid)
    if (own) return !swapTaken.get(own.id)
    for (const e of rules.swaps.values()) if (e.class === classId && swapTaken.get(e.id) && swapReplaces(e, fid, f, fromSub)) return true
    return false
  }
  const askSwaps = (cls: ClassDef, n: number, sub: SubclassDef | undefined, lv: Build['levels'][number], src: string, ctx: ChoiceCtx) => {
    for (const e of rules.swaps.values()) {
      if (e.class !== cls.id || swapLevel(e) !== n || (e.subclass ?? undefined) !== sub?.id) continue
      const names = swapReplacedNames(rules, e, subclassOf.get(cls.id))
      handleChoice({ id: e.id, name: `${e.name} (optional)`, desc: e.desc ?? '' }, {
        kind: 'option', pick: 1, options: [
          { id: e.id, name: `Take ${e.name}`, desc: e.desc ?? '' },
          { id: `${e.id}:keep`, name: `Keep ${names.join(' and ') || 'what you have'}`, desc: '' },
        ],
      }, 'level', e.id, lv.choices?.[e.id], src, ctx)
      swapTaken.set(e.id, (lv.choices?.[e.id] ?? [])[0] === e.id)
    }
  }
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
  // Why this feat can't be taken right now (at this character level), or null.
  const featBlocked = (ft: FeatDef, at: number): string | null => {
    const p = ft.prereq
    if (!p) return null
    if (p.level && at < p.level) return `Needs level ${p.level}`
    if (p.feature && !features.some(x => x.name === p.feature)) return `Needs the ${p.feature} feature`
    const score = (a: string) => scoreNow(a as Ability)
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

  const addFeature = (f: Feature, source: string, ctx: { classId?: string; level?: number; classLevel?: number; storeOf?: ChoiceCtx['storeOf'] }, stored?: string[]) => {
    for (const r of f.replaces ?? []) replaced.add(r)
    const ids = (stored ?? []).filter(s => typeof s === 'string')
    if (!f.hidden) {
      features.push({
        id: f.id, name: f.name, desc: f.desc, source,
        chosen: ids.length ? ids.map(id => chosenName(f.choice, id, ctx.storeOf)) : undefined,
        chosenDetails: detailsFor(f.choice, ids),
        ...(sheetOnly(f) ? { sheetOnly: true } : {}),
      })
    }
    takeGrants(f.grants, source, ctx.classId, f.id, f.name)
  }
  // A spell a feature grants counts as known right away, so later choices
  // (Pact of the Tome, Magical Secrets) don't offer it again.
  function noteSpell(g: Grant, from: string, info: { classId?: string; feature: string; feat: boolean }) {
    if (g.type !== 'spell' || known.has(g.spell)) return
    if ((g.minLevel ?? 1) <= Math.max(1, build.levels?.length ?? 0)) {
      known.set(g.spell, from)
      knownInfo.set(g.spell, { ...info, ...(g.note ? { note: g.note } : {}) })
      knownAt.set(g.spell, Math.max(grantLevel ?? 1, g.minLevel ?? 1))
    }
  }

  const originProficiencies: Sheet['originProficiencies'] = []
  // ── Languages every character starts with (2024) ──
  if (R.startingLanguages) {
    const s = R.startingLanguages
    for (const id of s.fixed) { proficient.add(id); originProficiencies.push({ id, source: STARTING_LANGUAGES }) }
    handleChoice({ id: STARTING_LANGUAGES_KEY, name: 'Languages', desc: '' }, { kind: 'proficiency', pick: s.pick, from: s.from },
      'species', STARTING_LANGUAGES_KEY, build.speciesChoices?.[STARTING_LANGUAGES_KEY], STARTING_LANGUAGES, {})
  }

  // ── Species ──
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
        // Variant Human counts as Human for prerequisites (Prodigy).
        for (const c of s.countsAs ?? []) {
          speciesTags.add(c.toLowerCase())
          const other = rules.species.get(c)
          if (other) speciesTags.add(other.name.toLowerCase())
        }
        if (s.size) speciesTags.add(`size:${s.size.toLowerCase()}`)
        if (s.speed) speed = s.speed
        for (const [a, n] of Object.entries(s.abilityBonuses ?? {})) addBonus(a as Ability, n ?? 0, s.name)
        for (const l of s.languages ?? []) { proficient.add(l); originProficiencies.push({ id: l, source: s.name }) }
        for (const f of s.features ?? []) {
          const stored = build.speciesChoices?.[f.id]
          addFeature(f, s.name, { storeOf }, stored)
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
      if (bg.feature) features.push({ id: `${bg.id}:feature`, name: bg.feature.name, desc: bg.feature.desc, source: bg.name })
      const storeOf = (k: string) => build.backgroundChoices?.[k]
      if (bg.abilities?.length) {
        handleChoice({ id: 'background-abilities', name: 'Ability scores', desc: '' }, { kind: 'abilityBonus', pick: 3, from: bg.abilities, spread: true },
          'background', 'background-abilities', storeOf('background-abilities'), bg.name, { storeOf, bonusLabel: bg.name })
      }
      for (const c of bg.choices ?? []) {
        handleChoice({ id: c.id, name: c.name, desc: '' }, c, 'background', c.id, build.backgroundChoices?.[c.id], bg.name, { storeOf })
      }
      if (bg.feat) {
        const ft = rules.feats.get(bg.feat.id)
        if (ft) takeFeat(ft, 'background', 'background-feat', `Feat (${bg.name})`, { storeOf }, bg.feat.option)
        else problems.push(`${bg.name}: ${gone(bg.feat.id, `its feat, ${nameOf(rules, bg.feat.id)}, isn't in this campaign's rules`)}.`)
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

  const meets = (req: ClassDef['multiclass']['prereq']) => {
    const all = Object.entries(req.all ?? {}).every(([a, min]) => scoreNow(a as Ability) >= (min ?? 0))
    const any = !req.any?.length || req.any.some(o => Object.entries(o).every(([a, min]) => scoreNow(a as Ability) >= (min ?? 0)))
    return all && any
  }

  const timelineRaw: { level: number; cls: ClassDef; classLevel: number; hpRaw: number; f0: number; f1: number; c0: number; c1: number }[] = []
  levels.forEach((lv, i) => {
    const charLevel = i + 1
    if (i === 1) for (const check of afterFirstLevel.splice(0)) check()
    grantLevel = charLevel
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

    // Proficiencies and skills from the class itself. Only the first class
    // gives all of them and its saving throws; a class taken up later gives
    // just its multiclassing share (a bard: light armor, a skill, an instrument).
    const toolPick = (tc: ClassDef['toolChoice']) => {
      if (!tc?.pick) return
      handleChoice({ id: 'class-tools', name: tc.name ?? `${cls.name} tools`, desc: '' },
        { kind: 'proficiency', pick: tc.pick, from: tc.from }, 'level', 'class-tools', lv.choices?.['class-tools'], src, ctx)
    }
    if (i === 0) {
      firstClass = cls
      for (const s of cls.savingThrows) saves.add(s)
      for (const p of cls.proficiencies) proficient.add(p)
      if (cls.skillChoice.pick) {
        handleChoice({ id: 'class-skills', name: `${cls.name} skills`, desc: '' },
          { kind: 'skill', pick: cls.skillChoice.pick, from: cls.skillChoice.from }, 'level', 'class-skills', lv.choices?.['class-skills'], src, ctx)
      }
      toolPick(cls.toolChoice)
    } else if (n === 1) {
      for (const p of cls.multiclass.proficiencies) proficient.add(p)
      const sc = cls.multiclass.skillChoice
      if (sc?.pick) {
        handleChoice({ id: 'class-skills', name: `${cls.name} skill`, desc: '' },
          { kind: 'skill', pick: sc.pick, from: sc.from }, 'level', 'class-skills', lv.choices?.['class-skills'], src, ctx)
      }
      toolPick(cls.multiclass.toolChoice)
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
    askSwaps(cls, n, undefined, lv, src, ctx)
    const gained = cls.levels[String(n)] ?? []
    for (const fid of gained) {
      const f = cls.features[fid]
      if (!f || swappedOut(cls.id, fid, f, false)) continue
      if (isSubclassFeature(R, cls, fid, n)) {
        const stored = lv.choices?.subclass ?? []
        const wrongSpecies = (s: SubclassDef) => !!s.species?.length && !s.species.some(x => speciesTags.has(x.toLowerCase()))
        const options = [...rules.subclasses.values()].filter(s => s.class === cls.id && !rules.turnedOff.has(s.id))
          .map(s => ({ id: s.id, name: s.name, ...(wrongSpecies(s) ? { disabled: `Needs ${speciesListText(s.species!, rules)}` } : {}) }))
        choices.push({ scope: 'level', level: charLevel, key: 'subclass', title: cls.subclassTitle, kind: 'subclass', pick: 1, options, selected: stored, source: src })
        const sub = stored[0] && !rules.turnedOff.has(stored[0]) ? rules.subclasses.get(stored[0]) : undefined
        if (stored[0] && !sub && rules.turnedOff.has(stored[0])) problems.push(`Level ${charLevel}: ${gone(stored[0], '')}.`)
        else if (stored[0] && (!sub || sub.class !== cls.id)) problems.push(`Level ${charLevel}: "${stored[0]}" isn't a ${cls.name} ${cls.subclassTitle.toLowerCase()}.`)
        else if (sub && wrongSpecies(sub)) problems.push(`Level ${charLevel}: ${sub.name} needs ${speciesListText(sub.species!, rules)}.`)
        if (sub && sub.class === cls.id) subclassOf.set(cls.id, sub)
        addFeature({ ...f, hidden: true }, src, ctx)
        continue
      }
      const stored = lv.choices?.[fid]
      // Multiclassing: Unarmored Defense from a second class isn't gained;
      // the first one stays. Listed so the level shows why.
      const had = !e24 && ONCE_ONLY_FEATURES.has(f.name) ? features.find(x => x.name === f.name && !x.source.startsWith(`${cls.name} `)) : undefined
      if (had) {
        features.push({ id: f.id, name: `${f.name} (not gained)`, source: src, sheetOnly: true,
          desc: `You already have ${f.name} from ${had.source.replace(/\s+\d+$/, '')}. A second class can't give it again, so that one stays.` })
        continue
      }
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
      if (!f?.choice?.pickFromCounter || gained.includes(fid) || swappedOut(cls.id, fid, f, false)) continue
      if (!firstLevelWith(cls, fid, n)) continue
      const pick = counterDelta(cls, f.choice.pickFromCounter, n)
      if (pick <= 0) continue
      const stored = lv.choices?.[fid]
      handleChoice(f, f.choice, 'level', fid, stored, src, { ...ctx, pick })
      const ids = (stored ?? []).filter(s => typeof s === 'string')
      const rf = features.find(x => x.id === fid)
      if (rf && ids.length) {
        rf.chosen = [...(rf.chosen ?? []), ...ids.map(id => chosenName(f.choice, id, ctx.storeOf))]
        rf.chosenDetails = [...(rf.chosenDetails ?? []), ...(detailsFor(f.choice, ids) ?? [])]
      }
    }

    // Subclass features at this class level.
    const sub = subclassOf.get(cls.id)
    if (sub) {
      askSwaps(cls, n, sub, lv, `${sub.name} ${n}`, ctx)
      for (const fid of sub.levels[String(n)] ?? []) {
        const f = sub.features[fid]
        if (!f || swappedOut(cls.id, fid, f, true)) continue
        const stored = lv.choices?.[fid]
        addFeature(f, `${sub.name} ${n}`, ctx, stored)
        if (f.choice) handleChoice(f, f.choice, 'level', fid, stored, `${sub.name} ${n}`, ctx)
      }
    }
    timelineRaw.push({ level: charLevel, cls, classLevel: n, hpRaw: hpRolls - hp0, f0, f1: features.length, c0, c1: choices.length })
  })
  for (const check of afterFirstLevel.splice(0)) check()
  grantLevel = undefined

  // ── Totals ──
  const total = levels.length
  const profBonus = R.proficiencyBonus[Math.max(0, Math.min(19, total - 1))] ?? 2
  const abilities = {} as Sheet['abilities']
  for (const a of ABILITIES) {
    const score = base[a] + bonus[a]
    if (score > 20) problems.push(`${ABILITY_NAMES[a]} would be ${score}; the maximum is 20.`)
    // Then the increases that may pass 20, each up to its own maximum.
    const final = over[a].reduce((s, x) => Math.max(s, Math.min(x.max, s + x.n)), Math.min(20, score))
    abilities[a] = {
      base: base[a], score: final, mod: mod(final),
      parts: [{ label: 'Rolled', value: base[a] }, ...bonusParts[a]], capped: score > 20,
    }
  }
  const conMod = abilities.con.mod
  const hpPerLevel = grantsFrom.reduce((n, g) => n + (g.grant.type === 'hpPerLevel' && !g.grant.class ? g.grant.value : 0), 0)
  // Hit points that come once, or only with one class's levels, by the
  // character level they arrive at.
  const hpAt = (level: number, classId: string, classLvl: number) => grantsFrom.reduce((n, { grant: g, classId: from, level: at = 1 }) => {
    if (g.type === 'hp') return n + (at === level ? g.value : 0)
    if (g.type !== 'hpPerLevel' || !g.class || from !== classId || level < at) return n
    return n + (level === at ? g.value * classLvl : g.value)
  }, 0)
  const hpExtra = timelineRaw.reduce((n, t) => n + hpAt(t.level, t.cls.id, t.classLevel), 0)
  const hpMax = total ? hpRolls + total * conMod + total * hpPerLevel + hpExtra : 0
  for (const g of grantsFrom) if (g.grant.type === 'speed' && speed != null && (g.grant.minLevel ?? 1) <= Math.max(1, total)) speed += g.grant.value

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
    knownAt.set(g.grant.spell, Math.max(g.level ?? 1, g.grant.minLevel ?? 1))
    knownInfo.set(g.grant.spell, {
      classId: g.classId, feature: g.feature, feat: rules.feats.has(g.feature) || g.source.startsWith('Feat'),
      ...(g.grant.note ? { note: g.grant.note } : {}),
    })
  }

  // ── Spellcasting ──
  const spellcasting: SpellcastingInfo[] = []
  const spellLists: Sheet['spells'] = []
  const classSpellList = new Map<string, Sheet['spells'][number]>()   // class id -> its list, for spells features teach
  // Classes whose slots go into the multiclass caster level (all but Pact
  // Magic), once they can cast: a 1st-level paladin has no Spellcasting yet.
  const slotCasters: { name: string; className: string; level: number; progression: 'full' | 'half' | 'third'; roundUp: boolean; row: number[]; maxSpellLevel: number }[] = []
  const notYet: string[] = []
  let pact: Sheet['pact'] = null
  let pactFrom: { name: string; className: string; level: number } | null = null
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
    // Always prepared from this class level on, so not worth picking (2024,
    // where a sorcerer, bard or warlock has them too).
    const alwaysFrom = new Map(e24 ? (sub?.spells ?? []).filter(s => s.mode === 'always' && counts(s)).map(s => [s.spell, s.classLevel]) : [])
    const expanded = new Set((sub?.spells ?? []).filter(s => s.mode === 'expanded' && counts(s)).map(s => s.spell))
    // Picks left over from before a class or subclass change (a fighter who
    // was an Eldritch Knight) are ignored here; the builder drops them
    // (dropUnusedSpells). They used to show as "Fighter doesn't cast spells"
    // and block finishing a level.
    if (!sc) continue
    // The lists its spells come from: its own class's (or the one it borrows),
    // plus any the subclass adds (Divine Soul: the cleric's).
    const lists = [sc.list ?? cid, ...(sub?.spellLists ?? [])]
    // With more lists from a later level (2024 Magical Secrets): the ones at
    // class level k, for spells of level 1 and up.
    const listsAt = (k: number) => (sc.extraLists && k >= sc.extraLists.from ? [...new Set([...lists, ...sc.extraLists.lists])] : lists)
    const listNameAt = (k: number) => listsAt(k).map(id => rules.classes.get(id)?.name.toLowerCase() ?? local(id)).join(' or ')
    const listName = listNameAt(1)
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
      if (p?.count) {
        pact = { count: p.count, level: p.level }; maxSpellLevel = p.level
        pactFrom = { name: casterName, className: cls.name, level: n }
      }
    } else if (sc.slots) {
      const row = sc.slots[n - 1] ?? []
      maxSpellLevel = row.reduce((hi, c, i) => (c > 0 ? i + 1 : hi), 0)
      if (maxSpellLevel > 0) {
        const progression = sc.progression === 'full' || sc.progression === 'half' ? sc.progression : 'third'
        slotCasters.push({ name: casterName, className: cls.name, level: n, progression, roundUp: progression === 'half' && !!sc.roundUp, row, maxSpellLevel })
      } else {
        const from = sc.slots.findIndex(r => r.some(c => c > 0)) + 1
        if (from > n) notYet.push(`${casterName} ${n} gives no spell slots yet; they start at ${cls.name.toLowerCase()} level ${from}.`)
      }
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
    } else if (sc.mode === 'prepared' && sc.spellsKnown) {
      spellsAllowed = sc.spellsKnown[n - 1] ?? 0
      spellsFormula = `Prepared spells at ${levelText} ${n}`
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
      const first = e24 ? 'level 1' : '1st level'
      spellsFormula = (n === 1 ? `6 at ${first}` : `6 at ${first} + 2 for each ${levelText} after that (${n - 1} × 2)`)
        + (extra ? ` + ${extra} copied from scrolls or other books (allowed by your DM)` : '')
      if (extra) spellbookExtra = extra
      preparedAllowed = sc.spellsKnown ? sc.spellsKnown[n - 1] ?? 0 : Math.max(1, m + n)
      preparedFormula = sc.spellsKnown ? `Prepared spells at ${levelText} ${n}` : `${modText} + ${levelText} (${n})${atLeastOne(m + n)}`
    }
    const onListAt = (s: SpellDef, k: number) => s.classes.some(c => (s.level ? listsAt(k) : lists).includes(c)) || expanded.has(s.id)
    const onList = (s: SpellDef) => onListAt(s, n)
    // The subclass's spells that aren't on the class's own list anyway.
    const addedIds = [...expanded].filter(id => { const s = rules.spells.get(id); return !!s && !s.classes.some(c => lists.includes(c)) })
    const picked = build.spells?.[cid] ?? { cantrips: [], spells: [] }
    const prepared = sc.mode === 'spellbook' ? strs(picked.prepared) : []
    // A spell you already know from a feature (a racial cantrip, Fey Touched)
    // isn't offered again from the level that feature comes; one a feature's
    // choice took (Pact of the Tome) isn't offered at any level. A pick like
    // that shows up in `problems`.
    const offerAt = (s: SpellDef, level: number, at = n) => !((alwaysFrom.get(s.id) ?? 99) <= at)
      && (!known.has(s.id) || (!choiceKnown.has(s.id) && (knownAt.get(s.id) ?? 1) > level))
    const all = [...rules.spells.values()]
    const classCantrips = all.filter(s => s.level === 0 && onList(s))
    const classSpells = all.filter(s => s.level >= 1 && onList(s))
    const listCantrips = classCantrips.filter(s => offerAt(s, Math.max(1, total)))
    const listSpells = classSpells.filter(s => offerAt(s, Math.max(1, total)))
    const granted = [...known].map(([id, source]) => ({ s: rules.spells.get(id), source }))
      .filter((g): g is { s: SpellDef; source: string } => !!g.s && onList(g.s))
      .map(g => ({ ...spellRef(g.s), source: g.source }))
    const spellName = (id: string) => rules.spells.get(id)?.name ?? nameOf(rules, id)
    const isOffSchool = (id: string) => {
      const s = rules.spells.get(id)
      return !!schools && !!s && s.level >= 1 && !schools.has(s.school.toLowerCase())
    }
    const offCount = (ids: string[]) => ids.filter(isOffSchool).length
    const missing = (id: string) => `${gone(id, `${nameOf(rules, id)} isn't in this campaign's rules`)}. Pick another, or ask your DM to add it`
    const levelProblem = (s: SpellDef, cap: number, at: string) => s.level === 0
      ? `${s.name} is a cantrip`
      : cap > 0 ? `${s.name} is ${lvlText(s.level)}; at ${levelText} ${at} you can ${e24 ? `take up to ${lvlText(cap)}` : `learn up to ${ordinalWord(cap)}`}`
      : `${s.name} is ${lvlText(s.level)}, and at ${levelText} ${at} you can't learn spells yet`

    // ── Level by level: what each level of this class adds, gives up and
    // takes instead. Cantrips and spells known (or in the spellbook) build up
    // here, so each level only offers what it may add then.
    const cantripsNow: string[] = []
    const bookNow: string[] = []
    const learnedAt: Record<string, number> = {}
    const copiedIds = sc.mode === 'spellbook' ? strs(picked.copied) : []
    const picks: PendingChoice[] = []
    let schoolFlagged = false
    let cn = 0
    levels.forEach((lv, i) => {
      if (lv.class !== cid) return
      cn++
      const charLevel = i + 1
      const step = levelSpellStep(sc, cn, cls, sub)
      const stored = (key: string) => strs(lv.choices?.[key])
      const cantripsBefore = [...cantripsNow]
      const firstPick = picks.length
      const push = (part: LevelSpellPick['part'], key: string, title: string, pick: number, options: SpellDef[], extra: Partial<LevelSpellPick>) => {
        const c: PendingChoice = {
          scope: 'level', level: charLevel, key, title, kind: 'spell', pick,
          options: options.map(s => ({ id: s.id, name: s.name, desc: s.level === 0 ? 'Cantrip' : `Level ${s.level}` })),
          selected: stored(key), source: `${casterName} ${cn}`,
          ...(part === 'swap' || part === 'cantripSwap' ? { optional: true } : {}),
          spells: {
            classId: cid, className: casterName, part, mode: sc.mode, classLevel: cn, maxSpellLevel: step.cap, options: options.map(spellRef), doubled: [],
            ...(sub && options.some(s => addedIds.includes(s.id)) ? { added: Object.fromEntries(options.filter(s => addedIds.includes(s.id)).map(s => [s.id, sub.name])) } : {}),
            ...extra,
          },
        }
        choices.push(c)
        picks.push(c)
      }
      const plural = (n: number, one: string, many = `${one}s`) => `${n === 1 ? 'one' : n === 2 ? 'two' : n} ${n === 1 ? one : many}`
      const upTo = step.cap ? (e24 ? `, up to ${lvlText(step.cap)}` : ` of up to ${ordinalWord(step.cap)} level`) : ''
      const spellList = listNameAt(cn)

      // New cantrips.
      const selC = stored(LEVEL_SPELL_KEYS.cantrips)
      if (step.cantrips > 0 || selC.length) {
        const title = `${casterName} cantrips`
        const where = `Level ${charLevel}, ${title}`
        push('cantrips', LEVEL_SPELL_KEYS.cantrips, title, step.cantrips, classCantrips.filter(s => offerAt(s, charLevel, cn) && !cantripsNow.includes(s.id)), {
          note: step.cantrips ? `${cls.name} level ${cn}: ${plural(step.cantrips, 'new cantrip')}.` : `${cls.name} level ${cn} gives no new cantrips.`,
        })
        if (selC.length > step.cantrips) problems.push(step.cantrips ? `${where}: pick ${step.cantrips}, not ${selC.length}.` : `${where}: ${levelText} ${cn} gives no new cantrips; untick ${selC.length === 1 ? 'it' : 'them'}.`)
        selC.forEach((id, k) => {
          const s = rules.spells.get(id)
          if (selC.indexOf(id) !== k) problems.push(`${where}: ${spellName(id)} is picked twice.`)
          else if (!s) problems.push(`${where}: ${missing(id)}.`)
          else if (s.level !== 0 || !onList(s)) problems.push(`${where}: ${s.name} isn't a ${listName} cantrip.`)
          else if (cantripsNow.includes(id)) problems.push(`${where}: you already know ${s.name} (from level ${learnedAt[id]}).`)
          if (!cantripsNow.includes(id)) { cantripsNow.push(id); learnedAt[id] = charLevel }
        })
      }
      // Trading a cantrip for another (2024).
      const selCX = stored(LEVEL_SPELL_KEYS.cantripSwap)
      if (step.cantripSwap || selCX.length) {
        const title = 'Replace a cantrip'
        const where = `Level ${charLevel}, ${title}`
        const spare = cantripsBefore.filter(id => (alwaysFrom.get(id) ?? 99) <= cn).map(spellName)
        push('cantripSwap', LEVEL_SPELL_KEYS.cantripSwap, title, 2,
          classCantrips.filter(s => offerAt(s, charLevel, cn) && !cantripsBefore.includes(s.id) && !selC.includes(s.id)), {
            note: `${sc.cantripSwap === 'rest' ? 'After any long rest' : `On reaching ${levelText} ${cn}`} you may give up one ${listName} cantrip you know for another. Optional.${spare.length ? ` ${sub!.name} gives you ${spare.join(' and ')} now, so swap ${spare.length === 1 ? 'it' : 'those'} for something else.` : ''}`,
          })
        const [out, inn] = selCX
        if (!step.cantripSwap) problems.push(`${where}: there's nothing to replace at ${levelText} ${cn}; clear it.`)
        else {
          const s = inn ? rules.spells.get(inn) : undefined
          if (selCX.length > 2) problems.push(`${where}: pick one cantrip to give up and one to take instead.`)
          if (out && !cantripsBefore.includes(out)) problems.push(`${where}: you don't know ${spellName(out)} before this level, so it can't be the one you give up.`)
          if (inn && !s) problems.push(`${where}: ${missing(inn)}.`)
          else if (s && (s.level !== 0 || !onList(s))) problems.push(`${where}: ${s.name} isn't a ${listName} cantrip.`)
          else if (s && cantripsBefore.includes(s.id)) problems.push(`${where}: you already know ${s.name}.`)
          else if (s && selC.includes(s.id)) problems.push(`${where}: ${s.name} is also one of the cantrips you learn at this level.`)
          if (out && inn && cantripsBefore.includes(out) && inn !== out) {
            cantripsNow.splice(cantripsNow.indexOf(out), 1)
            delete learnedAt[out]
            if (!cantripsNow.includes(inn)) { cantripsNow.push(inn); learnedAt[inn] = charLevel }
          }
        }
      }

      // New spells: known, or written into the spellbook. Then the swap.
      const before = [...bookNow]
      const selS = stored(LEVEL_SPELL_KEYS.spells)
      const selX = stored(LEVEL_SPELL_KEYS.swap)
      const [out, inn] = selX
      const allowance = schools ? sc.anySchool?.[cn - 1] ?? 0 : 0
      const keptBefore = out ? before.filter(id => id !== out) : before
      const eligible = classSpells.filter(s => offerAt(s, charLevel, cn) && s.level <= step.cap && onListAt(s, cn))
      const schoolInfo = (room: number): Partial<LevelSpellPick> => (schools ? { schools: sc.schools, offSchoolRoom: Math.max(0, room) } : {})
      if (step.spells > 0 || selS.length) {
        const book = sc.mode === 'spellbook'
        const title = book ? `${casterName} spellbook` : `${casterName} spells`
        const where = `Level ${charLevel}, ${title}`
        push('spells', LEVEL_SPELL_KEYS.spells, title, step.spells,
          eligible.filter(s => !before.includes(s.id) && s.id !== inn && !copiedIds.includes(s.id)), {
            note: !step.spells ? `${cls.name} level ${cn} adds no spells.`
              : book ? `${cls.name} level ${cn}: ${plural(step.spells, `${listName} spell`)}${upTo}${e24 ? ',' : ''} for your spellbook.`
              : `${cls.name} level ${cn}: ${plural(step.spells, `new ${spellList} spell`)}${upTo}.`,
            ...schoolInfo(allowance - offCount(keptBefore) - (inn && isOffSchool(inn) ? 1 : 0)),
          })
        if (selS.length > step.spells) {
          problems.push((step.spells ? `${where}: pick ${step.spells}, not ${selS.length}.` : `${where}: ${levelText} ${cn} adds no spells; untick ${selS.length === 1 ? 'it' : 'them'}.`)
            + (step.swap ? ` Took one in place of a spell you ${e24 ? 'had' : 'knew'}? Untick it here and use Replace a spell instead.` : ''))
        }
        selS.forEach((id, k) => {
          const s = rules.spells.get(id)
          if (selS.indexOf(id) !== k) problems.push(`${where}: ${spellName(id)} is picked twice.`)
          else if (!s) problems.push(`${where}: ${missing(id)}.`)
          else if (!onListAt(s, cn)) problems.push(`${where}: ${s.name} isn't on the ${spellList} list.`)
          else if (s.level < 1 || s.level > step.cap) problems.push(`${where}: ${levelProblem(s, step.cap, String(cn))}.`)
          else if (before.includes(id)) problems.push(`${where}: ${s.name} is already ${book ? 'in your spellbook' : 'one of your spells'} (from level ${learnedAt[id]}).`)
          else if (id === inn) problems.push(`${where}: ${s.name} is also the spell you swap in at this level.`)
          if (!bookNow.includes(id)) { bookNow.push(id); learnedAt[id] = charLevel }
        })
      }
      if (step.swap || selX.length) {
        const title = 'Replace a spell'
        const where = `Level ${charLevel}, ${title}`
        // Learned earlier, and always prepared by now: a spell it costs nothing to give up.
        const spare = before.filter(id => (alwaysFrom.get(id) ?? 99) <= cn).map(spellName)
        push('swap', LEVEL_SPELL_KEYS.swap, title, 2,
          eligible.filter(s => !before.includes(s.id) && !selS.includes(s.id) && !copiedIds.includes(s.id)), {
            known: before.map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s).map(spellRef),
            note: `On reaching ${levelText} ${cn} you may give up one ${e24 ? `prepared ${cls.name.toLowerCase()} spell` : `${listName} spell you know`} for another${upTo}${schools ? `; it must be ${schoolsText} unless the one it replaces isn't` : ''}. Optional.${spare.length ? ` ${sub!.name} always prepares ${spare.join(' and ')} for you now, so swap ${spare.length === 1 ? 'it' : 'those'} for something else.` : ''}`,
            ...schoolInfo(allowance - offCount(keptBefore) - offCount(selS)),
          })
        if (!step.swap) {
          problems.push(`${where}: ${sc.mode === 'known' ? `there's nothing to replace at ${levelText} ${cn}` : `${casterName} doesn't swap spells on gaining a level`}; clear it.`)
        } else {
          if (selX.length > 2) problems.push(`${where}: pick one spell to give up and one to take instead.`)
          if (out && !before.includes(out)) problems.push(`${where}: you don't ${e24 ? 'have' : 'know'} ${spellName(out)} before this level, so it can't be the one you give up.`)
          const s = inn ? rules.spells.get(inn) : undefined
          if (inn && !s) problems.push(`${where}: ${missing(inn)}.`)
          else if (s && !onListAt(s, cn)) problems.push(`${where}: ${s.name} isn't on the ${spellList} list.`)
          else if (s && (s.level < 1 || s.level > step.cap)) problems.push(`${where}: ${levelProblem(s, step.cap, String(cn))}.`)
          else if (s && before.includes(s.id)) problems.push(`${where}: you already ${e24 ? 'have' : 'know'} ${s.name}.`)
          else if (s && selS.includes(s.id)) problems.push(`${where}: ${s.name} is also one of the spells you learn at this level.`)
          if (out && inn && before.includes(out) && inn !== out) {
            bookNow.splice(bookNow.indexOf(out), 1)
            delete learnedAt[out]
            if (!bookNow.includes(inn)) { bookNow.push(inn); learnedAt[inn] = charLevel }
          }
        }
      }
      // Every pick at this level also says what the class knew before it, and
      // when the next spell level opens (for the picker's "3rd at bard 5").
      if (picks.length > firstPick) {
        const refsOf = (ids: string[]) => ids.map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s).map(spellRef)
        const knownCantrips = refsOf(cantripsBefore)
        const knownSpells = refsOf(before)
        let next: LevelSpellPick['next']
        for (let k = cn + 1; k <= 20 && !next; k++) {
          const lvl = maxSpellLevelAt(cls, k, sub)
          if (lvl > step.cap) next = { spellLevel: lvl, classLevel: k, at: `${cls.name.toLowerCase()} ${k}` }
        }
        for (const c of picks.slice(firstPick)) {
          c.spells!.known = knownSpells
          c.spells!.knownCantrips = knownCantrips
          if (next) c.spells!.next = next
        }
      }
      // Eldritch Knight, Arcane Trickster: only so many from other schools.
      if (schools && !schoolFlagged) {
        const off = bookNow.filter(isOffSchool)
        if (off.length > allowance) {
          schoolFlagged = true
          problems.push(`Level ${charLevel}, ${casterName} spells: ${off.length} of your spells (${off.map(spellName).join(', ')}) aren't ${schoolsText}; at ${levelText} ${cn} only ${allowance} can be from another school.`)
        }
      }
    })

    // Wizard: spells copied into the book in play, in the places the DM allowed.
    const extraPlaces = spellbookExtra ?? 0
    if (copiedIds.length > extraPlaces) {
      problems.push(`${casterName}: ${copiedIds.length} spells copied into your spellbook, but your DM has allowed ${extraPlaces}. Copied ${copiedIds.length - extraPlaces === 1 ? 'one' : 'some'} from a scroll or another book? Ask your DM to allow it.`)
    }
    copiedIds.forEach((id, k) => {
      const s = rules.spells.get(id)
      const where = `${casterName}, copied spells`
      if (copiedIds.indexOf(id) !== k) problems.push(`${where}: ${spellName(id)} is picked twice.`)
      else if (!s) problems.push(`${where}: ${missing(id)}.`)
      else if (!onList(s)) problems.push(`${where}: ${s.name} isn't on the ${listName} list.`)
      else if (s.level < 1 || s.level > maxSpellLevel) problems.push(`${where}: ${levelProblem(s, maxSpellLevel, String(n))}.`)
      else if (bookNow.includes(id)) problems.push(`${where}: ${s.name} is already in your spellbook (from level ${learnedAt[id]}).`)
    })
    // A wizard's free spells from a feature (Evocation Savant) are in it too.
    const freeIds = [...intoBook.get(cid)?.keys() ?? []]
    const book = sc.mode === 'spellbook' ? [...new Set([...bookNow, ...copiedIds, ...freeIds])] : bookNow

    // A prepared caster's list is the one usually prepared, picked as a whole.
    const usual = sc.mode === 'prepared' ? strs(picked.spells) : []
    if (sc.mode === 'prepared') {
      if (usual.length > spellsAllowed) problems.push(`${casterName}: ${usual.length} spells, but you can prepare ${spellsAllowed}.`)
      for (const id of usual) {
        const s = rules.spells.get(id)
        if (!s) problems.push(`${casterName}: ${missing(id)}.`)
        else if (!onList(s)) problems.push(`${casterName}: ${s.name} isn't on the ${listName} list.`)
        else if (s.level < 1 || s.level > maxSpellLevel) problems.push(`${casterName}: ${s.name} is level ${s.level}; you can prepare up to level ${maxSpellLevel}.`)
      }
    }
    if (preparedAllowed != null && prepared.length > preparedAllowed) {
      problems.push(`${casterName}: ${prepared.length} spells prepared, but you can prepare ${preparedAllowed}.`)
    }
    for (const id of prepared) {
      if (!book.includes(id)) problems.push(`${casterName}: ${nameOf(rules, id)} is prepared but isn't in your spellbook.`)
    }

    // A class pick a feature also gives: the feature wins, so the pick is the
    // one to change (or, for spells known, to swap out at a later level).
    const doubled = new Set([...cantripsNow, ...book, ...usual].filter(id => known.has(id) && !(freeIds.includes(id) && learnedAt[id] == null)
      && (learnedAt[id] == null || (knownAt.get(id) ?? 1) <= learnedAt[id])))
    // The same for a spell the subclass always prepares, once it does.
    if (alwaysFrom.size) {
      const classLevelAt = new Map<number, number>()
      let k = 0
      levels.forEach((lv, i) => { if (lv.class === cid) classLevelAt.set(i + 1, ++k) })
      for (const [id, at] of Object.entries(learnedAt)) {
        if ((alwaysFrom.get(id) ?? 99) > (classLevelAt.get(at) ?? 0)) continue
        problems.push(`Level ${at}, ${casterName}: ${spellName(id)} is always prepared thanks to ${sub!.name}; pick another.`)
      }
    }
    for (const id of doubled) {
      const at = learnedAt[id]
      problems.push(`${at ? `Level ${at}, ` : ''}${casterName}: you already know ${spellName(id)} from ${known.get(id)}; pick another${sc.mode === 'known' && at ? ' (or swap it out at a later level)' : ''}.`)
    }
    for (const c of picks) {
      const ids = c.spells!.part === 'swap' ? c.selected.slice(1, 2) : c.selected
      c.spells!.doubled = ids.filter(id => doubled.has(id) && learnedAt[id] === c.level && rules.spells.has(id))
        .map(id => ({ ...spellRef(rules.spells.get(id)!), source: known.get(id)! }))
    }

    // How this class may change its spells, for the sheet and the print.
    const clsLower = cls.name.toLowerCase()
    const firstCasting = (sc.pact ?? []).findIndex(p => (p?.count ?? 0) > 0) + 1 || (sc.slots ?? []).findIndex(r => r.some(x => x > 0)) + 1
    const upToNow = maxSpellLevel > 0 ? `, up to ${lvlText(maxSpellLevel)}` : ''
    const alwaysNote = always.length && sub ? ` Your ${sub.name} spells are always prepared and don't count.` : ''
    const replaceRule = e24 ? [
      maxSpellLevel === 0 && firstCasting > n ? `No spells yet; they start at ${clsLower} level ${firstCasting}.` : '',
      maxSpellLevel === 0 ? ''
        : sc.mode === 'known'
          ? `You have ${spellsAllowed} prepared spells. Each time you gain a ${clsLower} level, you may swap one for another ${listNameAt(n)} spell${upToNow}.${alwaysNote}`
          : sc.mode === 'prepared'
            ? `You prepare ${spellsAllowed} ${listNameAt(n)} spells${upToNow}. After a long rest you may ${sc.restSwap === 'one' ? 'swap one of them for another' : 'change any of them'}.${alwaysNote}`
            : `You prepare ${preparedAllowed} of the spells in your spellbook, and may change any of them after a long rest. Each ${clsLower} level adds two spells to the book.${alwaysNote}`,
      !(sc.cantripsKnown ?? []).some(x => x > 0) ? ''
        : sc.cantripSwap === 'rest' ? 'After a long rest you may also swap one cantrip.'
        : sc.cantripSwap === 'level' ? `You may also swap one cantrip each time you gain a ${clsLower} level.`
        : "Cantrips can't be swapped.",
    ].filter(Boolean).join(' ') : [
      maxSpellLevel === 0 && firstCasting > n ? `No spells yet; they start at ${clsLower} level ${firstCasting}.` : '',
      sc.mode === 'known'
        ? `Each time you gain a ${clsLower} level, you may swap one ${listName} spell you know for another ${listName} spell${upToNow}${schools ? `; it must be ${schoolsText} unless the one it replaces isn't` : ''}.`
        : sc.mode === 'prepared'
          ? `After a long rest, prepare a new list of ${spellsAllowed} ${listName} spell${spellsAllowed === 1 ? '' : 's'} (${spellsFormula})${upToNow}${always.length && sub ? `; your ${sub.name} spells are always prepared and don't count` : ''}.`
          : `After a long rest, choose which ${preparedAllowed} spellbook spell${preparedAllowed === 1 ? ' is' : 's are'} prepared (${preparedFormula}). Spells in the book are never swapped out; each ${clsLower} level adds two.`,
      (sc.cantripsKnown ?? []).some(x => x > 0) ? "Cantrips can't be swapped." : '',
    ].filter(Boolean).join(' ')

    const refs = (ids: string[]) => ids.map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s).map(spellRef)
    const info: SpellcastingInfo = {
      classId: cid, className: casterName, ability: sc.ability, mode: sc.mode,
      saveDc: 8 + profBonus + m, attackBonus: profBonus + m,
      cantripsAllowed, spellsAllowed, spellsFormula, spellsNote, preparedAllowed, preparedFormula, spellbookExtra, maxSpellLevel,
      options: {
        cantrips: listCantrips.map(spellRef),
        spells: listSpells.filter(s => s.level <= maxSpellLevel).map(spellRef),
      },
      fromFeatures: {
        cantrips: granted.filter(s => s.level === 0),
        spells: granted.filter(s => s.level >= 1),
      },
      ...(sub && addedIds.length ? { added: { from: sub.name, spells: refs(addedIds).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) } } : {}),
      replaceRule,
      learnedAt,
      ...(sc.mode === 'spellbook' ? { copied: refs(copiedIds) } : {}),
    }
    spellcasting.push(info)

    // One the subclass always prepares is listed there, not twice (2024).
    const bookRefs = refs(sc.mode === 'prepared' ? usual : book).filter(s => sc.mode === 'spellbook' || !alwaysFrom.has(s.id))
    const preparedRefs = bookRefs.filter(s => prepared.includes(s.id))
    const from: Record<string, string> = {}
    // A cantrip the subclass gives (the Arid land's Fire Bolt) sits with the cantrips.
    const subCantrips = e24 ? always.filter(s => s.level === 0 && !cantripsNow.includes(s.id)) : []
    for (const s of subCantrips) from[s.id] = sub!.name
    for (const id of freeIds) from[id] = intoBook.get(cid)!.get(id)!
    const mastered = [...bookAlways.get(cid) ?? []].filter(([id]) => book.includes(id))
    for (const [id, f] of mastered) from[id] = f
    const entry: Sheet['spells'][number] = {
      source: casterName,
      cantrips: [...refs(cantripsNow), ...subCantrips.map(spellRef)],
      spells: bookRefs,
      always: [...always.filter(s => !subCantrips.includes(s) && !(e24 && s.level === 0)).map(spellRef), ...refs(mastered.map(([id]) => id))],
      ...(Object.keys(from).length ? { from } : {}),
      ...(sc.mode === 'spellbook' ? { spellbook: true } : {}),
      ...(preparedRefs.length ? { prepared: preparedRefs } : {}),
    }
    spellLists.push(entry)
    classSpellList.set(cid, entry)
  }
  // One caster class uses its own table. More than one: full casters add every
  // level, half casters (paladin, ranger) add their levels together and then
  // halve them, third casters (Eldritch Knight) a third, both rounded down; an
  // artificer's levels are halved rounded up. The sum is read off the
  // multiclass table. Pact Magic never joins in.
  const pooled = (p: 'full' | 'half' | 'third', up = false) => slotCasters.filter(c => c.progression === p && c.roundUp === up)
  const levelsOf = (list: typeof slotCasters) => list.reduce((t, c) => t + c.level, 0)
  const casterLevel = levelsOf(pooled('full')) + Math.floor(levelsOf(pooled('half')) / 2) + Math.ceil(levelsOf(pooled('half', true)) / 2)
    + Math.floor(levelsOf(pooled('third')) / 3)
  const slots = slotCasters.length > 1
    ? (R.multiclassSlots[casterLevel - 1] ?? Array(9).fill(0))
    : slotCasters[0]?.row ?? Array(9).fill(0)
  const slotsExplained: string[] = []
  if (slotCasters.length === 1) {
    const c = slotCasters[0]
    slotsExplained.push(`Spell slots from the ${c.name} table at ${c.className.toLowerCase()} level ${c.level}.`)
  } else if (slotCasters.length > 1) {
    const label = (c: (typeof slotCasters)[number]) => `${c.name} ${c.level}`
    const parts = pooled('full').map(label)
    for (const [p, div, word, up] of [['half', 2, 'half', false], ['half', 2, 'half', true], ['third', 3, 'a third', false]] as const) {
      const list = pooled(p, up)
      if (!list.length) continue
      const total = levelsOf(list)
      const n = up ? Math.ceil(total / div) : Math.floor(total / div)
      parts.push(`${n} (${word} of ${list.map(label).join(' + ')}${total % div ? (up ? ', rounded up' : ', rounded down') : ''})`)
    }
    slotsExplained.push(`Caster level ${casterLevel} = ${parts.join(' + ')}. With more than one spellcasting class, your slots come from the multiclass spellcaster table at that level.`)
    const highestSlot = slots.reduce((hi, c, i) => (c > 0 ? i + 1 : hi), 0)
    if (highestSlot > Math.max(...slotCasters.map(c => c.maxSpellLevel), pact?.level ?? 0)) {
      slotsExplained.push('Each class still learns spells only up to the level it could cast on its own; your higher slots cast those spells at a higher level.')
    }
  }
  if (pact && pactFrom) {
    slotsExplained.push(slotCasters.length
      ? `${pactFrom.className} levels don't add to these slots: Pact Magic (${pactFrom.name} ${pactFrom.level}) gives its own, which come back on a short rest. Either kind of slot can cast spells from any of your classes.`
      : `Pact slots from Pact Magic (${pactFrom.name} ${pactFrom.level}): all of them ${lvlText(pact.level)}, and they come back on a short rest.`)
  }
  slotsExplained.push(...notYet)

  // Fills a feature's numbers: "{prof}/long rest", "{counter:ki}".
  const ctxFor = (classId?: string) => (classId ? classLevel.get(classId) ?? 0 : 0)
  const fill = (tpl: string | undefined, classId?: string): string => (tpl ?? '').replace(/\{(\w+)(?::([\w-]+))?(?:\*(\d+))?\}/g, (_, kind: string, arg?: string, times?: string) => {
    if (times) return String(Number(fill(`{${kind}${arg ? `:${arg}` : ''}}`, classId)) * Number(times))
    if (kind === 'prof') return String(profBonus)
    if (kind === 'mod' && arg) return String(Math.max(1, abilities[arg as Ability]?.mod ?? 0))
    if (kind === 'level' && !arg) return String(total)
    if (kind === 'tier') return String(total >= 17 ? 4 : total >= 11 ? 3 : total >= 5 ? 2 : 1)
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

  // Spells from features and traits. One a class or subclass feature teaches
  // ("you learn the light cantrip", Eyes of the Dark's darkness, Pact of the
  // Chain's find familiar, Magical Secrets) joins that class's list as a spell
  // you know, noting the feature. The rest (a trait's or feat's spell, one
  // cast for ki, only as a ritual or once per rest) are listed under where
  // they came from ("Infernal Legacy"), with how they're cast.
  const bySource = new Map<string, SpellDef[]>()
  const sourceNotes = new Map<string, Record<string, string>>()
  const featureText = (info: { feature?: string; desc?: string }) =>
    info.desc ?? (info.feature ? findFeature(rules, info.feature)?.desc ?? rules.feats.get(info.feature)?.desc : undefined) ?? ''
  for (const [id, src] of known) {
    const s = rules.spells.get(id)
    if (!s) continue
    const info = knownInfo.get(id)
    const about = spellInText(info ? featureText(info) : '', s.name, !!info?.desc)
    const how = s.level === 0 ? undefined : castNote(info?.note ?? '') ?? castNote(about.rest)
    const plainNote = info?.note && !castNote(info.note) && info.note.length <= 40 ? info.note : undefined
    const list = info?.classId && !info.feat && teaches(about.sentence) ? classSpellList.get(info.classId) : undefined
    if (info?.classId && intoBook.get(info.classId)?.has(id)) continue   // in the spellbook already
    if (list) {
      const has = (l: SpellRef[]) => l.some(x => x.id === id)
      if (s.level === 0) { if (!has(list.cantrips)) list.cantrips.push(spellRef(s)) }
      else if (!has(list.always) && !has(list.spells)) {
        // Magical Secrets counts against the spells you know; most others don't.
        if (/always|n.t count against|not counting against/i.test(about.sentence) || list.spellbook) list.always.push(spellRef(s))
        else list.spells.push(spellRef(s))
      }
      ;(list.from ??= {})[id] = src
      const note = how ? `also ${how}${/rest$/.test(how) ? ' without a slot' : ''}` : plainNote
      if (note) (list.notes ??= {})[id] = note
      continue
    }
    ;(bySource.get(src) ?? bySource.set(src, []).get(src)!).push(s)
    const note = how ?? plainNote
    if (note) (sourceNotes.get(src) ?? sourceNotes.set(src, {}).get(src)!)[id] = note
  }
  // A trait's action that casts a spell (Infernal Legacy's hellish rebuke,
  // once per long rest as a 2nd-level spell) is listed with that trait's
  // spells too.
  const actionSpells = new Set<string>()
  for (const g of grantsFrom) {
    if (g.grant.type !== 'action' || (g.grant.minLevel ?? 1) > Math.max(1, total)) continue
    const from = findFeature(rules, g.feature)?.name ?? rules.feats.get(g.feature)?.name ?? g.source
    const bare = (g.grant.name ?? '').replace(` (${from})`, '').toLowerCase()
    const s = [...rules.spells.values()].find(x => x.name.toLowerCase() === bare)
    if (!s || known.has(s.id) || actionSpells.has(s.id)) continue
    actionSpells.add(s.id)
    ;(bySource.get(from) ?? bySource.set(from, []).get(from)!).push(s)
    const castAt = /as a (?:(\d)(?:st|nd|rd|th)-level|level (\d)) spell/i.exec(g.grant.summary ?? '')
    const note = [g.grant.uses ? fill(g.grant.uses, g.classId) : '', castAt ? `as ${lvlText(Number(castAt[1] ?? castAt[2]))}` : ''].filter(Boolean).join(', ')
    if (note) (sourceNotes.get(from) ?? sourceNotes.set(from, {}).get(from)!)[s.id] = note
  }
  for (const [src, list] of bySource) {
    const notes = sourceNotes.get(src)
    const ab = castWith.get(src)
    const casting = ab ? { ability: ab, saveDc: 8 + profBonus + abilities[ab].mod, attackBonus: profBonus + abilities[ab].mod } : undefined
    spellLists.push({ ...(casting ? { casting } : {}), source: src, cantrips: list.filter(s => s.level === 0).map(spellRef), spells: list.filter(s => s.level > 0).map(spellRef), always: [], ...(notes ? { notes } : {}) })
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
    if (atk) {
      atk.summary = e24 ? `Attack ${cheat.attacks} times, with a weapon or an Unarmed Strike (Extra Attack).`
        : `Make ${cheat.attacks} weapon attacks (Extra Attack). Grapple or shove replaces one attack.`
    }
  }
  // What a player looks for first: Attack and Cast a Spell, then everything
  // that is theirs (features, items), then the basic actions anyone has.
  const rank = (e: CheatEntry) => (e.source !== 'Rules' ? 1 : e.name === 'Attack' || e.name === 'Cast a Spell' || (e.name === 'Magic' && hasSpells) ? 0 : 2)
  for (const k of ['action', 'bonus', 'reaction', 'other'] as const) {
    cheat[k] = cheat[k].map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).map(x => x.e)
  }
  const seen = new Set<string>()
  for (const l of spellLists) {
    // A wizard can only cast what's prepared, once anything is marked prepared.
    for (const s of [...l.cantrips, ...(l.prepared ?? l.spells), ...l.always]) {
      if (seen.has(s.id) || actionSpells.has(s.id)) continue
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
      const entry: SheetResource = {
        name: g.grant.name,
        amount: n == null ? '?' : n >= 999 ? 'unlimited' : `${n}${g.grant.unit ? ` ${g.grant.unit}` : ''}`,
        ...(g.grant.per ? { per: g.grant.per } : {}),
        ...(g.grant.note ? { note: fill(g.grant.note, g.classId) } : {}),
        source: whose(g.source),
      }
      // The same pool from two classes (Channel Divinity from cleric and
      // paladin): the uses don't add up; whichever class gives more sets them.
      const prev = resourceMap.get(g.grant.name)
      if (prev && prev.source !== entry.source) {
        const had = parseInt(prev.amount, 10)
        const keep = n == null || (!Number.isNaN(had) && had >= n)
        resourceMap.set(g.grant.name, {
          ...(keep ? prev : entry),
          source: [...new Set([...prev.source.split(', '), entry.source])].join(', '),
          note: 'More than one class gives it; the uses don’t add up, the highest number counts.',
        })
        continue
      }
      resourceMap.set(g.grant.name, entry)
    }
  }
  const resources = [...resourceMap.values()]

  // Class spells are choices of their level, so they count like any other;
  // prepared lists and copied spells are optional.
  const hitDiceText = [...hitDice].sort((a, b) => b[0] - a[0]).map(([die, count]) => `${count}d${die}`).join(' + ')
  const complete = problems.length === 0 && !!build.species && !!build.background && total > 0 && choices.every(choiceDone)

  void firstClass
  // A subclass's spells at the class level that gives them (the Fiend's
  // burning hands and command at warlock 1), as entries of that level.
  const subSpellsAt = (cls: ClassDef, classLevel: number): ResolvedFeature[] => {
    const sub = subclassOf.get(cls.id)
    if (!sub) return []
    return (sub.spells ?? [])
      .filter(s => s.classLevel === classLevel && rules.spells.has(s.spell) && (!s.requires || chosenOptions.has(s.requires)))
      .map(s => ({
        id: `${sub.id}:spell:${s.spell}`, name: rules.spells.get(s.spell)!.name, spell: s.spell,
        desc: subclassSpellNote(s.mode, sub.name, cls.name, cls.subclassTitle, e24), source: `${sub.name} ${classLevel}`,
        ...(s.mode === 'expanded' ? { listOnly: true } : {}),
      }))
  }

  // Spells a class or subclass feature, a chosen option or a feat gives
  // outright (Light Domain's light, Spirit Seeker's rituals, Fey Touched's
  // misty step), at the level they come with. One that waits for a later
  // level is an unlock (below).
  const grantedSpellsAt = (level: number): ResolvedFeature[] => grantsFrom.flatMap(g => {
    if (g.grant.type !== 'spell' || g.level == null || !rules.spells.has(g.grant.spell)) return []
    if (g.level !== level || (g.grant.minLevel ?? 1) > g.level) return []
    const from = findFeature(rules, g.feature)?.name ?? rules.feats.get(g.feature)?.name ?? g.source
    return [{
      id: `${g.feature}:grant:${g.grant.spell}`, name: rules.spells.get(g.grant.spell)!.name, spell: g.grant.spell, source: from,
      desc: g.grant.note ?? `From ${from}; it says how you cast it. It doesn't count against the spells you pick.`,
    }]
  })

  // Grants that switch on at a later character level (a tiefling's Hellish
  // Rebuke at 3rd and darkness at 5th; Eyes of the Dark's darkness at 3rd),
  // as entries of that level.
  const unlocks: Sheet['unlocks'] = []
  for (const g of grantsFrom) {
    const at = 'minLevel' in g.grant ? g.grant.minLevel ?? 1 : 1
    if (at <= (g.level ?? 1)) continue
    const from = findFeature(rules, g.feature)?.name ?? rules.feats.get(g.feature)?.name ?? g.source
    const g2 = g.grant
    let name: string, desc: string, spell: string | undefined
    if (g2.type === 'action') {
      name = g2.name ?? from
      desc = [fill(g2.summary, g.classId), g2.uses ? `Uses: ${fill(g2.uses, g.classId)}.` : ''].filter(Boolean).join(' ')
      // An action that is a spell cast by the trait (Infernal Legacy's Hellish
      // Rebuke) shows that spell too.
      const bare = name.replace(` (${from})`, '').toLowerCase()
      spell = [...rules.spells.values()].find(s => s.name.toLowerCase() === bare)?.id
    } else if (g2.type === 'spell') {
      name = rules.spells.get(g2.spell)?.name ?? local(g2.spell)
      desc = g2.note ?? `You can now cast it with ${from}.`
      if (rules.spells.has(g2.spell)) spell = g2.spell
    } else if (g2.type === 'resource') {
      name = g2.name
      desc = g2.note ?? ''
    } else {
      name = from
      desc = ''
    }
    name = name.replace(` (${from})`, '')
    const id = `${g.feature}@${at}:${name}`
    if (unlocks.some(u => u.feature.id === id)) continue
    unlocks.push({ level: at, feature: { id, name, desc: desc || (findFeature(rules, g.feature)?.desc ?? ''), source: from, ...(spell ? { spell } : {}) } })
  }

  // Class levels so far, level by level, for each level's slots.
  const levelsSoFar = new Map<string, number>()
  const timeline: TimelineLevel[] = timelineRaw.map(t => ({
    ...slotsFor(rules, levelsSoFar.set(t.cls.id, t.classLevel), subclassOf),
    level: t.level,
    classId: t.cls.id,
    className: t.cls.name,
    classLevel: t.classLevel,
    hpGained: t.hpRaw + conMod + hpPerLevel + hpAt(t.level, t.cls.id, t.classLevel),
    // Everything gained at that level, including what later levels replaced
    // (the timeline is history; the sheet shows only what's current).
    gained: [...features.slice(t.f0, t.f1), ...subSpellsAt(t.cls, t.classLevel), ...grantedSpellsAt(t.level),
      ...unlocks.filter(u => u.level === t.level).map(u => u.feature)],
    // Its own choices, then its class spell picks (worked out after the levels).
    choices: choices.filter(c => c.scope === 'level' && c.level === t.level),
    ...(() => {
      const sub = subclassOf.get(t.cls.id)
      const now = maxSpellLevelAt(t.cls, t.classLevel, sub)
      return now > maxSpellLevelAt(t.cls, t.classLevel - 1, sub) ? { newSpellLevel: now } : {}
    })(),
  }))
  return {
    ...(e24 ? { edition: '2024' as const } : {}),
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
    slotsExplained,
    resources,
    spells: spellLists,
    cheat,
    choices,
    originProficiencies,
    problems,
    complete,
    timeline,
    unlocks,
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
// The part of a feature's text about one spell: its sentence (or all the
// text, when the spell was picked or isn't named) and the text from its name on.
function spellInText(text: string, name: string, picked: boolean): { sentence: string; rest: string } {
  if (picked || !text) return { sentence: text, rest: text }
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const k of [name, name.replace(/^[\w]+[’']s /, '')]) {
    const m = new RegExp(`\\b${esc(k)}\\b`, 'i').exec(text)
    if (!m) continue
    const start = text.lastIndexOf('. ', m.index) + 1
    const stop = text.indexOf('. ', m.index)
    return { sentence: text.slice(start, stop < 0 ? text.length : stop + 1), rest: text.slice(m.index) }
  }
  return { sentence: text, rest: text }
}

// Whether a feature's words teach the spell ("you learn", "you know", "count
// as cleric cantrips", "always prepared"), not just let you cast it.
function teaches(text: string): boolean {
  const t = text.toLowerCase()
    .replace(/(?:don.t|doesn.t|do not|does not|not) count(?:ing)? against[^.;)]*/g, '')
    .replace(/if you don.t already know it/g, '')
  return /\b(?:learn|learns|know|knows)\b|always (?:have [\w '’]*?)?prepared|count as [\w ]*?(?:spells?|cantrips?)|(?:spells?|cantrips?) for you\b/.test(t)
}

// How a feature lets you cast a spell, in a few words, from its note or the
// text from the spell's name on: "1/long rest", "at will", "for 2 ki".
function castNote(text: string): string | undefined {
  const t = text.toLowerCase()
  const found: [number, string][] = []
  const at = (re: RegExp, say: (m: RegExpExecArray) => string) => { const m = re.exec(t); if (m) found.push([m.index, say(m)]) }
  at(/\bat will\b/, () => 'at will')
  at(/\bonce\b[\s\S]{0,120}?\bshort or long rest/, () => '1/short rest')
  at(/\bonce\b[\s\S]{0,120}?\b(short|long) rest/, m => `1/${m[1]} rest`)
  at(/\bregain (?:that|the|this) use[^.]*?\b(short|long) rest/, m => `1/${m[1]} rest`)
  at(/\b(strength|dexterity|constitution|intelligence|wisdom|charisma) modifier times per (short|long) rest/, m => `${m[1][0].toUpperCase()}${m[1].slice(1)} modifier times per ${m[2]} rest`)
  at(/\b(\d+) ki\b/, m => `for ${m[1]} ki`)
  at(/\b(\d+) sorcery points?/, m => `for ${m[1]} sorcery points`)
  at(/\bonly as (?:a )?rituals?/, () => 'only as a ritual')
  at(/\bas (?:a )?rituals?( only)?\b/, m => (m[1] ? 'only as a ritual' : 'as a ritual'))
  found.sort((a, b) => a[0] - b[0])
  return found[0]?.[1]
}

/** The spells a feature gives outright, by name. */
export function featureSpellNames(f: Feature, rules: Pick<Rules, 'spells'>): string[] {
  return (f.grants ?? []).flatMap(g => (g.type === 'spell' && rules.spells.has(g.spell) ? [rules.spells.get(g.spell)!.name] : []))
}
// A feature's name with the spells it gives: "Spirit Seeker (Beast Sense, Speak with Animals)".
const withSpells = (f: Feature, rules: Pick<Rules, 'spells'>) => {
  const names = featureSpellNames(f, rules)
  return names.length ? `${f.name} (${names.join(', ')})` : f.name
}

/** What a subclass spell means for the player, in a sentence. */
export function subclassSpellNote(mode: 'always' | 'expanded', subName: string, className: string, subTitle?: string, e24 = false): string {
  const from = subTitle ? `From your ${subTitle.toLowerCase()} (${subName})` : `From ${subName}`
  return mode === 'always'
    ? `${from}: ${e24 ? "you always have it prepared, and it doesn't count against the spells you prepare" : "you always have it ready, and it doesn't count against the spells you know or prepare"}.`
    : `${from}: it joins the ${className.toLowerCase()} spell list for you, so you can pick it when you learn a spell.`
}

// Subclass features show once the subclass is chosen; before that the level
// that picks it says so.
export function previewLevels(sheet: Sheet, rules: Rules, count = 4): PreviewLevel[] {
  // Optional features that replace something: as the player answered, and
  // while unanswered, the old features plus the new ones marked optional.
  const taken = (id: string) => { const c = sheet.choices.find(x => x.key === id); return c?.selected.length ? c.selected[0] === id : undefined }
  const previewOut = (classId: string, fid: string, f: Feature, fromSub: boolean) => {
    const own = swapOwning(rules, fid)
    if (own) return taken(own.id) === false
    for (const e of rules.swaps.values()) if (e.class === classId && taken(e.id) && swapReplaces(e, fid, f, fromSub)) return true
    return false
  }
  const optionalNote = (fid: string, sub: SubclassDef | undefined) => {
    const own = swapOwning(rules, fid)
    if (!own || taken(own.id) !== undefined) return undefined
    const names = swapReplacedNames(rules, own, sub)
    return `Optional: instead of ${names.join(' and ') || 'what you have'}`
  }
  const out: PreviewLevel[] = []
  for (const cl of sheet.classLevels) {
    const cls = rules.classes.get(cl.id)
    if (!cls) continue
    const sub = cl.subclass ? rules.subclasses.get(cl.subclass.id) : undefined
    for (let n = cl.level + 1; n <= Math.min(20, cl.level + count); n++) {
      const list: PreviewLevel['features'] = []
      for (const fid of cls.levels[String(n)] ?? []) {
        const f = cls.features[fid]
        if (!f || f.hidden || previewOut(cls.id, fid, f, false)) continue
        const isSubclass = isSubclassFeature(rules.ruleset, cls, fid, n)
        list.push({
          name: withSpells(f, rules), desc: f.desc,
          choice: isSubclass ? `Choose your ${cls.subclassTitle.toLowerCase()}` : optionalNote(fid, sub)
            ?? (f.choice?.kind === 'asi' ? 'Ability scores or a feat' : f.choice ? 'You choose' : undefined),
        })
      }
      for (const fid of sub?.levels[String(n)] ?? []) {
        const f = sub!.features[fid]
        if (f && !f.hidden && !previewOut(cls.id, fid, f, true)) list.push({ name: withSpells(f, rules), desc: f.desc, choice: optionalNote(fid, sub) ?? (f.choice ? 'You choose' : undefined) })
      }
      // Its spells at this level (a land druid's, for the land picked).
      const picked = new Set(sheet.features.flatMap(f => f.chosenDetails?.map(d => d.id) ?? []))
      const subSpells = (sub?.spells ?? []).filter(s => s.classLevel === n && rules.spells.has(s.spell) && (!s.requires || picked.has(s.requires)))
      if (sub && subSpells.length) {
        list.push({
          name: `${subSpells.every(s => s.mode === 'expanded') ? `${sub.name} adds to your spell list` : `${sub.name} spells`}: ${subSpells.map(s => rules.spells.get(s.spell)!.name).join(', ')}`,
          desc: [...new Set(subSpells.map(s => s.mode))].map(m => subclassSpellNote(m, sub.name, cls.name, cls.subclassTitle, rules.ruleset.edition === '2024')).join(' '),
        })
      }
      const sc = cls.spellcasting ?? sub?.spellcasting
      if (sc) {
        const before = sc.slots?.[n - 2] ?? [], after = sc.slots?.[n - 1] ?? []
        const newLevel = after.findIndex((c, i) => c > 0 && !(before[i] > 0))
        const e24 = rules.ruleset.edition === '2024'
        const named = (l: number, what: string) => (e24 ? `Level ${l} ${what}` : `${ordinalWord(l)}-level ${what}`)
        if (newLevel >= 0) list.push({ name: named(newLevel + 1, 'spells'), desc: `You can now ${e24 ? 'prepare' : 'learn'} and cast spells of this level.` })
        if (sc.pact && sc.pact[n - 1]?.level > (sc.pact[n - 2]?.level ?? 0)) list.push({ name: named(sc.pact[n - 1].level, 'pact slots'), desc: 'Your pact slots are now this level.' })
      }
      // A trait or feature that switches on at the character level this would be.
      for (const u of sheet.unlocks ?? []) if (u.level === sheet.level + (n - cl.level)) list.push({ name: `${u.feature.name} (${u.feature.source})`, desc: u.feature.desc })
      out.push({ classId: cls.id, className: cls.name, classLevel: n, features: list })
    }
  }
  return out
}

const ordinalWord = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)

/** A spell level as its edition prints it: "3rd level", in 2024 "level 3". */
export const spellLevelText = (R: Pick<RulesetDef, 'edition'>, n: number): string => (R.edition === '2024' ? `level ${n}` : `${ordinalWord(n)} level`)

/** Headings for feats by category (2024). */
export const FEAT_CATEGORY_NAMES: Record<FeatCategory, string> = {
  origin: 'Origin feats', general: 'General feats', 'fighting-style': 'Fighting Style feats', 'epic-boon': 'Epic Boons',
}

// The languages every 2024 character starts with, as a choice kept with the
// species' ones; the builder keeps the picks when the species changes.
export const STARTING_LANGUAGES_KEY = 'starting-languages'
const STARTING_LANGUAGES = 'character creation'

// A spell choice's filter, apart from class lists and what the class can cast yet.
const DAMAGE = /\d+d\d+[\w ,]*? damage/i
function spellFits(s: SpellDef, f: NonNullable<Choice['filter']>): boolean {
  return (f.level == null || s.level === f.level)
    && (!f.levels?.length || f.levels.includes(s.level))
    && (f.cap == null || s.level <= f.cap)
    && (!f.ritual || s.ritual)
    && (!f.action || /^(1 )?action\b/i.test(s.castingTime))
    && (!f.damage || DAMAGE.test(s.desc))
    && (!f.attack || /spell attack/i.test(s.desc))
    && (!f.reach || Number(/(\d+)[- ](?:feet|foot)/i.exec(s.range)?.[1] ?? 0) >= 10)
}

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
  for (const [id, s] of newS) if (!oldS.has(id)) out.push({ group: 'spells', text: `New spell: ${s.name}${s.level ? ` (${after.edition === '2024' ? `level ${s.level}` : ordinalWord(s.level)})` : ' (cantrip)'}` })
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
// Optional class features that replace something (Rules.swaps).
// The one a feature id belongs to, if any.
function swapOwning(rules: Pick<Rules, 'swaps'>, fid: string): OptionalFeatureDef | undefined {
  for (const e of rules.swaps.values()) if (e.features[fid]) return e
  return undefined
}
// The class level it's asked at: its lowest.
function swapLevel(e: OptionalFeatureDef): number {
  return Math.min(...Object.keys(e.levels).map(Number))
}
// Does taking it leave out this feature? Names match a subclass feature's
// name, or its start ("Divine Strike (2d8)").
function swapReplaces(e: OptionalFeatureDef, fid: string, f: Feature, fromSub: boolean): boolean {
  if ((e.replaces ?? []).includes(fid)) return true
  return fromSub && (e.replacesNamed ?? []).some(n => f.name === n || f.name.startsWith(`${n} `))
}
// What it replaces, for "Keep Favored Enemy": names without "(2 types)".
function swapReplacedNames(rules: Pick<Rules, 'classes' | 'subclasses'>, e: OptionalFeatureDef, sub: SubclassDef | undefined): string[] {
  const cls = rules.classes.get(e.class)
  const own = e.subclass ? rules.subclasses.get(e.subclass) : undefined
  const names = (e.replaces ?? []).map(id => cls?.features[id]?.name ?? own?.features[id]?.name).filter((n): n is string => !!n)
  for (const f of Object.values(sub?.features ?? {})) if (swapReplaces(e, f.id, f, true) && !(e.replaces ?? []).includes(f.id)) names.push(f.name)
  return [...new Set(names.map(n => n.replace(/\s*\([^)]*\)$/, '')))]
}

// The class feature where the subclass is picked: the ruleset names it for its
// own classes; a pack's class marks it with an id ending in ":subclass".
function isSubclassFeature(R: Pick<RulesetDef, 'subclassChoiceFeatures'>, cls: ClassDef, fid: string, n: number): boolean {
  return fid === R.subclassChoiceFeatures[cls.id] || (n === cls.subclassLevel && fid.endsWith(':subclass'))
}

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
  const all = (f && 'choice' in f ? f.choice?.options : undefined) ?? []
  return c.from?.length ? all.filter(o => c.from!.includes(o.id)) : all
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
    p.level ? `Level ${p.level}` : '',
    p.feature ? `The ${p.feature} feature` : '',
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

// The spell slots and pact slots a set of class levels gives: the same sums
// resolve() makes for the sheet (one caster's own table, or the multiclass
// table at the pooled caster level; Pact Magic apart), without the
// explanations. The timeline uses it for each level, so the builder can show
// what that level added.
function slotsFor(rules: Rules, classLevels: Map<string, number>, subclassOf: Map<string, SubclassDef>): { slots: number[]; pact: Sheet['pact'] } {
  const casters: { level: number; progression: 'full' | 'half' | 'third'; roundUp: boolean; row: number[] }[] = []
  let pact: Sheet['pact'] = null
  for (const [cid, n] of classLevels) {
    const sc = rules.classes.get(cid)?.spellcasting ?? subclassOf.get(cid)?.spellcasting
    if (!sc) continue
    if (sc.pact) {
      const p = sc.pact[n - 1]
      if (p?.count) pact = { count: p.count, level: p.level }
    } else if (sc.slots) {
      const row = sc.slots[n - 1] ?? []
      if (!row.some(c => c > 0)) continue
      const progression = sc.progression === 'full' || sc.progression === 'half' ? sc.progression : 'third'
      casters.push({ level: n, progression, roundUp: progression === 'half' && !!sc.roundUp, row })
    }
  }
  const levelsOf = (p: 'full' | 'half' | 'third', up = false) => casters.filter(c => c.progression === p && c.roundUp === up).reduce((t, c) => t + c.level, 0)
  const casterLevel = levelsOf('full') + Math.floor(levelsOf('half') / 2) + Math.ceil(levelsOf('half', true) / 2) + Math.floor(levelsOf('third') / 3)
  const slots = casters.length > 1
    ? (rules.ruleset.multiclassSlots[casterLevel - 1] ?? Array(9).fill(0))
    : casters[0]?.row ?? Array(9).fill(0)
  return { slots: [...slots], pact }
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
const SHEET_ONLY_GRANTS = new Set<Grant['type']>(['proficiency', 'hpPerLevel', 'hp', 'speed', 'ability', 'halfProficiency', 'extraAttack'])
const SHEET_ONLY_CHOICES = new Set<ChoiceKind>(['asi', 'feat', 'skill', 'expertise', 'proficiency', 'abilityBonus', 'spell'])
function sheetOnly(f: Feature): boolean {
  if (f.grants?.some(g => g.type === 'action' || g.type === 'resource' || g.type === 'spell')) return false
  // "Spellcasting: Sorcerer", "Pact Magic"; the subclass's always-prepared lists.
  if (/^(spellcasting|pact magic)\b/i.test(f.name.trim()) || /^(oath|domain|circle) spells$/i.test(f.name.trim())) return true
  // Agonizing Blast, Spell Mastery: what they do is in the text, not the pick.
  if (f.choice?.filter?.mine) return false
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
// levelled below; that goes for a level's own picks too. Returns the same
// object when nothing was dropped.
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
  const stale = (build.levels ?? []).some(lv => !casts.has(lv.class) && Object.keys(lv.choices ?? {}).some(k => LEVEL_SPELL_KEY_SET.has(k)))
  if (kept.length === all.length && !stale) return build
  return {
    ...build,
    spells: Object.fromEntries(kept),
    levels: stale
      ? build.levels.map(lv => (casts.has(lv.class) ? lv : { ...lv, choices: Object.fromEntries(Object.entries(lv.choices ?? {}).filter(([k]) => !LEVEL_SPELL_KEY_SET.has(k))) }))
      : build.levels,
  }
}

// ── Spells picked level by level ─────────────────────────────────────────────

const strs = (a: unknown): string[] => (Array.isArray(a) ? a.filter((s): s is string => typeof s === 'string') : [])

// What reaching class level n of a spellcasting class adds: new cantrips, new
// spells (known, or two for a wizard's spellbook, six at 1st level), the
// highest spell level it can learn, and whether a spell known may be swapped.
// Multiclassed, each class counts as if it were the only one.
function levelSpellStep(sc: SpellcastingDef, n: number, cls: ClassDef, sub?: SubclassDef) {
  const cap = maxSpellLevelAt(cls, n, sub)
  const grow = (row: number[] | undefined) => Math.max(0, (row?.[n - 1] ?? 0) - (n > 1 ? row?.[n - 2] ?? 0 : 0))
  return {
    cap,
    cantrips: grow(sc.cantripsKnown),
    spells: sc.mode === 'known' ? grow(sc.spellsKnown) : sc.mode === 'spellbook' && cap > 0 ? (n === 1 ? 6 : 2) : 0,
    // A known-spells caster, on gaining a level in that class, once it knows spells.
    swap: sc.mode === 'known' && n > 1 && (sc.spellsKnown?.[n - 2] ?? 0) > 0,
    // 2024: a cantrip too, on gaining a level (a wizard after any long rest).
    cantripSwap: !!sc.cantripSwap && n > 1 && (sc.cantripsKnown?.[n - 2] ?? 0) > 0,
  }
}

// The class (or casting subclass) a build's level casts with, by class id.
function castersOf(build: Build, rules: Rules): Map<string, { cls: ClassDef; sub?: SubclassDef; sc: SpellcastingDef }> {
  const out = new Map<string, { cls: ClassDef; sub?: SubclassDef; sc: SpellcastingDef }>()
  for (const lv of build.levels ?? []) {
    const cls = rules.classes.get(lv.class)
    if (!cls) continue
    const pick = strs(lv.choices?.subclass)[0]
    const sub = pick ? rules.subclasses.get(pick) : undefined
    const prev = out.get(cls.id)
    const s = sub?.class === cls.id ? sub : prev?.sub
    const sc = cls.spellcasting ?? s?.spellcasting
    if (sc) out.set(cls.id, { cls, sub: s, sc })
  }
  return out
}

// The cantrips and spells a build's classes know for good, and until when: a
// cantrip from the level it's picked on, a spell known or in a spellbook until
// the character level it's swapped out at (a wizard's copied spells for good).
// A prepared caster's spells aren't here: that list changes every day.
// `what` says it for a person: "Warlock cantrip", "Bard spell"; `at` is the
// character level it was learned at.
function classSpellsHeld(build: Build, rules: Rules): Map<string, { what: string; until?: number; classId: string; at: number }> {
  const out = new Map<string, { what: string; until?: number; classId: string; at: number }>()
  for (const [cid, { cls, sub, sc }] of castersOf(build, rules)) {
    const name = cls.spellcasting || !sub ? cls.name : sub.name
    const spellWhat = sc.mode === 'spellbook' ? `${name} spellbook spell` : `${name} spell`
    const at = new Map<string, number>()
    const hold = (id: string, what: string, until?: number) => {
      const had = out.get(id)
      if (!had || (had.until != null && (until == null || until > had.until))) out.set(id, { what, ...(until != null ? { until } : {}), classId: cid, at: at.get(id) ?? 1 })
    }
    const book: string[] = []
    const cantrips: string[] = []
    const levels = build.levels ?? []
    // One list's picks and swap at a level: what comes in, what goes out.
    const take = (list: string[], picks: string[], swap: string[], what: string, level: number) => {
      for (const id of picks) if (!list.includes(id)) { list.push(id); at.set(id, level) }
      const [gone, inn] = swap
      if (!gone || !inn || !list.includes(gone) || list.includes(inn)) return
      hold(gone, what, level)
      list.splice(list.indexOf(gone), 1, inn)
      at.set(inn, level)
    }
    levels.forEach((lv, i) => {
      if (lv.class !== cid) return
      const picks = (key: string) => strs(lv.choices?.[key])
      take(cantrips, picks(LEVEL_SPELL_KEYS.cantrips), picks(LEVEL_SPELL_KEYS.cantripSwap), `${name} cantrip`, i + 1)
      if (sc.mode !== 'prepared') take(book, picks(LEVEL_SPELL_KEYS.spells), picks(LEVEL_SPELL_KEYS.swap), spellWhat, i + 1)
    })
    for (const id of cantrips) hold(id, `${name} cantrip`)
    for (const id of book) hold(id, spellWhat)
    if (sc.mode === 'spellbook') for (const id of strs(build.spells?.[cid]?.copied)) hold(id, spellWhat)
  }
  return out
}

// Where a build's class spell picks end up, class by class: the cantrips, and
// the spells known or in the spellbook after every level's swap (a wizard's
// copied spells included). A prepared caster's `spells` are its usual list.
function classSpellLists(build: Build, rules: Rules): Map<string, { cantrips: string[]; spells: string[] }> {
  const out = new Map<string, { cantrips: string[]; spells: string[] }>()
  for (const [cid, { sc }] of castersOf(build, rules)) {
    const cantrips: string[] = []
    const book: string[] = []
    for (const lv of build.levels ?? []) {
      if (lv.class !== cid) continue
      for (const id of strs(lv.choices?.[LEVEL_SPELL_KEYS.cantrips])) if (!cantrips.includes(id)) cantrips.push(id)
      const [gone, instead] = strs(lv.choices?.[LEVEL_SPELL_KEYS.cantripSwap])
      if (gone && instead && cantrips.includes(gone) && !cantrips.includes(instead)) cantrips.splice(cantrips.indexOf(gone), 1, instead)
      if (sc.mode === 'prepared') continue
      for (const id of strs(lv.choices?.[LEVEL_SPELL_KEYS.spells])) if (!book.includes(id)) book.push(id)
      const [out, inn] = strs(lv.choices?.[LEVEL_SPELL_KEYS.swap])
      if (out && inn && book.includes(out) && !book.includes(inn)) book.splice(book.indexOf(out), 1, inn)
    }
    const kept = build.spells?.[cid]
    const spells = sc.mode === 'prepared' ? strs(kept?.spells)
      : sc.mode === 'spellbook' ? [...book, ...strs(kept?.copied).filter(id => !book.includes(id))]
      : book
    out.set(cid, { cantrips, spells })
  }
  return out
}

// A build saved before spells were picked level by level keeps whole lists in
// `build.spells`. This shares them out over the levels as they could have been
// learned: cantrips in order, and spells lowest level first into the earliest
// level that could take them. A wizard's spells that no level has room for
// become copied ones; anything else that doesn't fit goes on the class's last
// level, where the engine says what's wrong. Nothing is dropped, and the lists
// stay as they were. Builds already level by level come back unchanged.
export function spellsToLevels(build: Build, rules: Rules): Build {
  if (build.spellsByLevel) return build
  const levels = (build.levels ?? []).map(lv => ({ ...lv, choices: { ...(lv.choices ?? {}) } }))
  const spells = { ...(build.spells ?? {}) }
  for (const [cid, { cls, sub, sc }] of castersOf(build, rules)) {
    const picked = build.spells?.[cid]
    if (!picked) continue
    const at = levels.map((lv, i) => ({ lv, i })).filter(x => x.lv.class === cid)
    if (!at.length) continue
    const steps = at.map((x, k) => ({ ...x, ...levelSpellStep(sc, k + 1, cls, sub) }))
    const share = (ids: string[], room: (s: typeof steps[number]) => number, levelOf: (id: string) => number) => {
      const per = steps.map(() => [] as string[])
      const rest: string[] = []
      const order = ids.map((id, k) => ({ id, k, lvl: levelOf(id) })).sort((a, b) => a.lvl - b.lvl || a.k - b.k)
      for (const { id, lvl } of order) {
        const k = steps.findIndex((s, j) => per[j].length < room(s) && (lvl === 0 || s.cap >= lvl))
        if (k >= 0) per[k].push(id); else rest.push(id)
      }
      return { per, rest }
    }
    const write = (key: string, per: string[][]) => per.forEach((ids, k) => { if (ids.length) steps[k].lv.choices[key] = ids })
    const levelOf = (id: string) => Math.max(1, rules.spells.get(id)?.level ?? 1)

    const c = share([...new Set(strs(picked.cantrips))], s => s.cantrips, () => 0)
    c.per[c.per.length - 1].push(...c.rest)
    write(LEVEL_SPELL_KEYS.cantrips, c.per)
    if (sc.mode === 'prepared') continue
    const s = share([...new Set(strs(picked.spells))], s => s.spells, levelOf)
    if (sc.mode === 'spellbook') spells[cid] = { ...picked, copied: [...strs(picked.copied), ...s.rest] }
    else s.per[s.per.length - 1].push(...s.rest)
    write(LEVEL_SPELL_KEYS.spells, s.per)
  }
  return { ...build, levels, spells, spellsByLevel: true }
}

// The build as the builder keeps it: picks for classes it no longer casts with
// dropped, spells level by level, and `build.spells` lists copied from the
// levels for older readers (see Build.spells). Call it on every change.
export function normalizeBuild(build: Build, rules: Rules): Build {
  const b = spellsToLevels(dropUnusedSpells(build, rules), rules)
  const spells = { ...(b.spells ?? {}) }
  for (const [cid, now] of classSpellLists(b, rules)) {
    const cur = spells[cid]
    if (!cur && !now.cantrips.length && !now.spells.length) continue
    const next = { ...(cur ?? {}), cantrips: now.cantrips, spells: now.spells }
    // A spell gone from the spellbook can't stay prepared.
    if (cur?.prepared) next.prepared = strs(cur.prepared).filter(id => now.spells.includes(id))
    spells[cid] = next
  }
  return { ...b, spells }
}

function prereqText(c: ClassDef): string {
  const all = Object.entries(c.multiclass.prereq.all ?? {}).map(([a, n]) => `${a.toUpperCase()} ${n}`)
  const any = (c.multiclass.prereq.any ?? []).map(o => Object.entries(o).map(([a, n]) => `${a.toUpperCase()} ${n}`).join(' & '))
  return `${c.name}: ${[...all, ...(any.length ? [any.join(' or ')] : [])].join(', ')}`
}
