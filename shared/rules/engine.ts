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
  type SpellDef, type SubclassDef, type Choice,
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
}

const byId = <T extends { id: string }>(list: T[] = []) => new Map(list.map(x => [x.id, x]))

export function loadRules(base: RulesetBundle, packs: PackDef[] = []): Rules {
  const rules: Rules = {
    ruleset: base.ruleset,
    classes: byId(base.classes),
    subclasses: byId(base.subclasses),
    species: byId(base.species),
    backgrounds: byId(base.backgrounds),
    feats: byId(base.feats),
    spells: byId(base.spells),
    packs: [],
    packProblems: [],
  }
  for (const pack of packs) {
    const problems = validatePack(pack, rules)
    rules.packProblems.push(...problems.map(p => `${pack.name || pack.id}: ${p}`))
    if (problems.some(p => p.startsWith('!'))) continue // structural: skip the pack
    rules.packs.push({ id: pack.id, name: pack.name, version: pack.version })
    const add = <T extends { id: string }>(target: Map<string, T>, list: T[] = []) => {
      for (const x of list) if (!target.has(x.id)) target.set(x.id, x)
    }
    add(rules.classes, pack.classes)
    add(rules.subclasses, pack.subclasses)
    add(rules.species, pack.species)
    add(rules.backgrounds, pack.backgrounds)
    add(rules.feats, pack.feats)
    add(rules.spells, pack.spells)
  }
  return rules
}

const CHOICE_KINDS = new Set<ChoiceKind>(['option', 'asi', 'skill', 'expertise', 'spell', 'abilityBonus', 'proficiency'])

// What a DM-written pack must get right. Problems starting with "!" make the
// whole pack unusable; the rest only affect the entry they name.
export function validatePack(pack: PackDef, rules: Pick<Rules, 'ruleset' | 'classes' | 'subclasses' | 'species' | 'spells' | 'feats' | 'backgrounds'>): string[] {
  const out: string[] = []
  if (!pack || typeof pack !== 'object') return ['! not a pack object']
  if (!pack.id || !/^[a-z0-9-]+$/.test(pack.id)) out.push('! "id" must be lowercase letters, digits and dashes')
  if (pack.extends !== rules.ruleset.id) out.push(`! "extends" is "${pack.extends}", but the campaign uses "${rules.ruleset.id}"`)
  if (out.length) return out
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
  const spellKnown = (id: string) => rules.spells.has(id) || (pack.spells ?? []).some(s => s.id === id)
  const checkChoice = (where: string, c: Choice | undefined) => {
    if (!c) return
    if (!CHOICE_KINDS.has(c.kind)) out.push(`${where}: unknown choice kind "${c.kind}"`)
    if (typeof c.pick !== 'number' && !c.pickFromCounter) out.push(`${where}: choice needs "pick"`)
    if (c.kind === 'option' && !(c.options?.length)) out.push(`${where}: an option choice needs "options"`)
    for (const o of c.options ?? []) needText('option', `${where} › ${o.id}`, o.name, o.desc)
    if (c.kind === 'spell') for (const s of c.from ?? []) if (!spellKnown(s)) out.push(`${where}: unknown spell "${s}"`)
  }
  const checkFeatures = (owner: string, levels: Record<string, string[]> | undefined, features: Record<string, Feature> | undefined) => {
    for (const [lvl, ids] of Object.entries(levels ?? {})) {
      if (!(Number(lvl) >= 1 && Number(lvl) <= 20)) out.push(`${owner}: level "${lvl}" isn't 1–20`)
      for (const id of ids) if (!features?.[id]) out.push(`${owner}: level ${lvl} lists "${id}", which isn't in "features"`)
    }
    for (const [key, f] of Object.entries(features ?? {})) {
      if (f.id !== key) out.push(`${owner}: feature key "${key}" doesn't match its id "${f.id}"`)
      needText('feature', f.id, f.name, f.desc)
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
  }
  for (const f of pack.feats ?? []) {
    if (!checkId('feat', f.id)) continue
    needText('feat', f.id, f.name, f.desc)
    checkChoice(`feat ${f.name}`, f.choice)
  }
  for (const s of pack.spells ?? []) {
    if (!checkId('spell', s.id)) continue
    needText('spell', s.id, s.name, s.desc)
    if (!(s.level >= 0 && s.level <= 9)) out.push(`spell "${s.id}": level must be 0–9`)
  }
  return out
}

// ── Resolving a build ────────────────────────────────────────────────────────

export interface HeldItem {
  name: string
  properties: { name: string; desc: string; economy?: Economy }[]
}

export interface ChoiceOption { id: string; name: string; desc?: string }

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
}

export interface ResolvedFeature {
  id: string
  name: string
  desc: string
  source: string
  chosen?: string[]
}

export interface SpellRef { id: string; name: string; level: number; castingTime: string }
export interface CheatEntry { name: string; summary: string; uses?: string; source: string }

export interface SpellcastingInfo {
  classId: string
  className: string
  ability: Ability
  mode: 'known' | 'prepared' | 'spellbook'
  saveDc: number
  attackBonus: number
  cantripsAllowed: number
  spellsAllowed: number | null   // null = no limit (wizard spellbook)
  maxSpellLevel: number
  options: { cantrips: SpellRef[]; spells: SpellRef[] }
}

export interface Sheet {
  level: number
  classLevels: { id: string; name: string; level: number; subclass?: { id: string; name: string } }[]
  species: { id: string; name: string } | null
  background: { id: string; name: string } | null
  profBonus: number
  abilities: Record<Ability, { base: number; score: number; mod: number }>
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
  spells: { source: string; cantrips: SpellRef[]; spells: SpellRef[]; always: SpellRef[] }[]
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
}

const mod = (score: number) => Math.floor((score - 10) / 2)
const local = (id: string) => id.slice(id.indexOf(':') + 1)
const spellRef = (s: SpellDef): SpellRef => ({ id: s.id, name: s.name, level: s.level, castingTime: s.castingTime })

// Average hit points per level after the first (PHB: half the die, rounded up).
export const averageHp = (die: number) => Math.floor(die / 2) + 1

export interface ResolveOptions {
  partyLevel?: number | null
  items?: HeldItem[]
}

export function resolve(build: Build, rules: Rules, opts: ResolveOptions = {}): Sheet {
  const problems: string[] = []
  const choices: PendingChoice[] = []
  const features: ResolvedFeature[] = []
  const grantsFrom: { grant: Grant; source: string; classId?: string; feature: string }[] = []
  const proficient = new Set<string>()        // proficiency ids: skill:x, armor:x…
  const expertise = new Set<string>()          // skill ids
  const known = new Set<string>()              // spell ids from features/species
  const chosenOptions = new Set<string>()      // option ids picked anywhere (for prerequisites)
  const replaced = new Set<string>()
  const R = rules.ruleset

  // ── Ability scores as rolled ──
  const base = {} as Record<Ability, number>
  for (const a of ABILITIES) {
    const v = Number(build.abilities?.[a])
    base[a] = Number.isFinite(v) ? v : 10
    if (!(Number.isInteger(v) && v >= 3 && v <= 18)) problems.push(`${ABILITY_NAMES[a]} ${build.abilities?.[a]} isn't a rolled score (3–18).`)
  }
  const bonus: Record<Ability, number> = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }

  // A picked id as a person would say it: "Dexterity", "Stealth", "Sylvan", "Mage Hand".
  const optionName = (c: Choice | undefined, id: string) => {
    const opt = c?.options?.find(o => o.id === id)
    if (opt) return opt.name
    if (id.startsWith('feat:')) return rules.feats.get(id.slice(5))?.name ?? id
    if ((ABILITIES as string[]).includes(id)) return ABILITY_NAMES[id as Ability]
    const skill = R.skills.find(s => s.id === id)
    if (skill) return skill.name
    if (R.proficiencyNames[id]) return R.proficiencyNames[id]
    const spell = rules.spells.get(id)
    if (spell) return spell.name
    return id.includes(':') ? local(id).replace(/-/g, ' ') : id
  }

  // Turn a feature's choice into a pending choice with its legal options, and
  // apply what was picked. `stored` is where the build keeps the answer.
  const handleChoice = (
    f: Feature, choice: Choice, scope: PendingChoice['scope'], key: string, stored: string[] | undefined,
    source: string, ctx: { level?: number; classId?: string; classLevel?: number; pick?: number },
  ) => {
    const pick = ctx.pick ?? choice.pick
    let options: ChoiceOption[] = []
    if (choice.kind === 'option') {
      options = (choice.options ?? []).filter(o => optionAllowed(o, ctx.classLevel ?? 0)).map(o => ({ id: o.id, name: o.name, desc: o.desc }))
    } else if (choice.kind === 'skill') {
      const pool = choice.from?.length ? choice.from : R.skills.map(s => s.id)
      options = pool.map(id => ({ id, name: R.skills.find(s => s.id === id)?.name ?? id }))
    } else if (choice.kind === 'expertise') {
      const pool = choice.from?.length ? choice.from : R.skills.map(s => s.id)
      options = pool.filter(id => proficient.has(`skill:${id}`)).map(id => ({ id, name: R.skills.find(s => s.id === id)?.name ?? id }))
    } else if (choice.kind === 'spell') {
      const pool = choice.from?.length
        ? choice.from.map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s)
        : [...rules.spells.values()].filter(s =>
            (!choice.filter?.class || s.classes.includes(choice.filter.class)) &&
            (choice.filter?.level == null || s.level === choice.filter.level))
      options = pool.map(s => ({ id: s.id, name: s.name, desc: s.level === 0 ? 'Cantrip' : `Level ${s.level}` }))
    } else if (choice.kind === 'abilityBonus') {
      options = (choice.from?.length ? choice.from : ABILITIES).map(a => ({ id: a, name: ABILITY_NAMES[a as Ability] ?? a }))
    } else if (choice.kind === 'proficiency') {
      const pool = choice.from?.length ? choice.from : R.languages.map(l => `language:${l.id}`)
      options = pool.map(id => ({ id, name: R.proficiencyNames[id] ?? local(id) }))
    } else if (choice.kind === 'asi') {
      options = [
        ...ABILITIES.map(a => ({ id: a, name: ABILITY_NAMES[a] })),
        ...[...rules.feats.values()].map(ft => ({ id: `feat:${ft.id}`, name: `Feat: ${ft.name}`, desc: ft.prereq?.text })),
      ]
    }

    const selected = (stored ?? []).filter(s => typeof s === 'string')
    const title = choice.kind === 'asi' ? 'Ability Score Improvement' : f.name
    choices.push({ scope, level: ctx.level, key, title, kind: choice.kind, pick: choice.kind === 'asi' ? 2 : pick, options, selected, source })

    // Apply and check.
    const legal = new Set(options.map(o => o.id))
    const where = ctx.level ? `Level ${ctx.level}, ${title}` : `${source}, ${title}`
    if (choice.kind === 'asi') {
      const feat = selected.find(s => s.startsWith('feat:'))
      if (feat) {
        const ft = rules.feats.get(feat.slice(5))
        if (!ft) problems.push(`${where}: unknown feat.`)
        else if (selected.length > 1) problems.push(`${where}: a feat replaces the whole ability score increase.`)
        else {
          for (const [a, min] of Object.entries(ft.prereq?.abilities ?? {})) {
            if (base[a as Ability] + bonus[a as Ability] < (min ?? 0)) problems.push(`${where}: ${ft.name} needs ${ABILITY_NAMES[a as Ability]} ${min}.`)
          }
          features.push({ id: ft.id, name: ft.name, desc: ft.desc, source: `Feat (level ${ctx.level})` })
          for (const g of ft.grants ?? []) grantsFrom.push({ grant: g, source: `Feat: ${ft.name}`, feature: ft.id })
          if (ft.choice) {
            handleChoice({ id: ft.id, name: ft.name, desc: ft.desc }, ft.choice, scope, `${key}:feat`,
              build.levels[(ctx.level ?? 1) - 1]?.choices?.[`${key}:feat`], `Feat: ${ft.name}`, ctx)
          }
        }
      } else {
        if (selected.length > 2) problems.push(`${where}: pick two +1s, or the same ability twice for +2.`)
        for (const a of selected) {
          if (!ABILITIES.includes(a as Ability)) problems.push(`${where}: "${a}" isn't an ability.`)
          else bonus[a as Ability] += 1
        }
      }
      return
    }
    if (selected.length > pick) problems.push(`${where}: pick ${pick}, not ${selected.length}.`)
    if (new Set(selected).size !== selected.length) problems.push(`${where}: the same option is picked twice.`)
    for (const s of selected) if (!legal.has(s)) problems.push(`${where}: "${optionName(choice, s)}" isn't an allowed choice here.`)
    for (const s of selected) {
      if (choice.kind === 'skill') {
        if (proficient.has(`skill:${s}`)) problems.push(`${where}: you're already proficient in ${s}.`)
        proficient.add(`skill:${s}`)
      } else if (choice.kind === 'expertise') expertise.add(s)
      else if (choice.kind === 'proficiency') proficient.add(s)
      else if (choice.kind === 'abilityBonus') bonus[s as Ability] += choice.amount ?? 1
      else if (choice.kind === 'spell') known.add(s)
      else if (choice.kind === 'option') {
        chosenOptions.add(s)
        const opt = choice.options?.find(o => o.id === s)
        for (const g of opt?.grants ?? []) grantsFrom.push({ grant: g, source, classId: ctx.classId, feature: opt!.id })
      }
    }
  }

  const optionAllowed = (o: Option, classLevel: number) => {
    if (o.prereq?.level && classLevel < o.prereq.level) return false
    if (o.prereq?.option && !chosenOptions.has(o.prereq.option)) return false
    // Spell prerequisites (Agonizing Blast needs eldritch blast) are checked
    // against the final spell list once spells are resolved.
    return true
  }

  const addFeature = (f: Feature, source: string, ctx: { classId?: string; level?: number; classLevel?: number }, chosen?: string[]) => {
    for (const r of f.replaces ?? []) replaced.add(r)
    if (!f.hidden) features.push({ id: f.id, name: f.name, desc: f.desc, source, chosen })
    for (const g of f.grants ?? []) grantsFrom.push({ grant: g, source, classId: ctx.classId, feature: f.id })
  }

  // ── Species ──
  let speciesInfo: Sheet['species'] = null
  let speed: number | null = null
  if (!build.species) {
    choices.push({ scope: 'species', key: 'species', title: 'Species', kind: 'option', pick: 1, options: [], selected: [], source: 'Species' })
  } else {
    const sp = rules.species.get(build.species)
    if (!sp) problems.push(`Unknown species "${build.species}".`)
    else {
      const children = [...rules.species.values()].filter(s => s.parent === sp.id)
      if (children.length) problems.push(`Choose a subspecies of ${sp.name}.`)
      const chain = sp.parent && rules.species.get(sp.parent) ? [rules.species.get(sp.parent)!, sp] : [sp]
      speciesInfo = { id: sp.id, name: sp.name }
      for (const s of chain) {
        if (s.speed) speed = s.speed
        for (const [a, n] of Object.entries(s.abilityBonuses ?? {})) bonus[a as Ability] += n ?? 0
        for (const l of s.languages ?? []) proficient.add(l)
        for (const f of s.features ?? []) {
          const stored = build.speciesChoices?.[f.id]
          addFeature(f, s.name, {}, stored?.map(id => optionName(f.choice, id)))
          if (f.choice) handleChoice(f, f.choice, 'species', f.id, stored, s.name, { level: undefined })
        }
      }
    }
  }

  // ── Background ──
  let backgroundInfo: Sheet['background'] = null
  if (build.background) {
    const bg = rules.backgrounds.get(build.background)
    if (!bg) problems.push(`Unknown background "${build.background}".`)
    else {
      backgroundInfo = { id: bg.id, name: bg.name }
      for (const p of bg.proficiencies) proficient.add(p)
      features.push({ id: `${bg.id}:feature`, name: bg.feature.name, desc: bg.feature.desc, source: bg.name })
      for (const c of bg.choices ?? []) {
        handleChoice({ id: c.id, name: c.name, desc: '' }, c, 'background', c.id, build.backgroundChoices?.[c.id], bg.name, {})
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
    if (!cls) { problems.push(`Level ${charLevel}: unknown class "${lv.class}".`); return }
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
    const ctx = { classId: cls.id, level: charLevel, classLevel: n }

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
        if (stored[0] && (!sub || sub.class !== cls.id)) problems.push(`Level ${charLevel}: "${stored[0]}" isn't a ${cls.name} ${cls.subclassTitle.toLowerCase()}.`)
        if (sub && sub.class === cls.id) subclassOf.set(cls.id, sub)
        addFeature({ ...f, hidden: true }, src, ctx)
        continue
      }
      const stored = lv.choices?.[fid]
      addFeature(f, src, ctx, stored?.map(id => optionName(f.choice, id)))
      if (f.choice) {
        const pick = f.choice.pickFromCounter ? counterDelta(cls, f.choice.pickFromCounter, n) : f.choice.pick
        handleChoice(f, f.choice, 'level', fid, stored, src, { ...ctx, pick })
      }
    }
    // Choices that grow with a counter on later levels (more invocations).
    for (const fid of Object.values(cls.levels).flat()) {
      const f = cls.features[fid]
      if (!f?.choice?.pickFromCounter || gained.includes(fid)) continue
      if (!firstLevelWith(cls, fid, n)) continue
      const pick = counterDelta(cls, f.choice.pickFromCounter, n)
      if (pick > 0) handleChoice(f, f.choice, 'level', fid, lv.choices?.[fid], src, { ...ctx, pick })
    }

    // Subclass features at this class level.
    const sub = subclassOf.get(cls.id)
    if (sub) {
      for (const fid of sub.levels[String(n)] ?? []) {
        const f = sub.features[fid]
        if (!f) continue
        const stored = lv.choices?.[fid]
        addFeature(f, `${sub.name} ${n}`, ctx, stored?.map(id => optionName(f.choice, id)))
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
    abilities[a] = { base: base[a], score: Math.min(20, score), mod: mod(Math.min(20, score)) }
  }
  const conMod = abilities.con.mod
  const hpPerLevel = grantsFrom.reduce((n, g) => n + (g.grant.type === 'hpPerLevel' ? g.grant.value : 0), 0)
  const hpMax = total ? hpRolls + total * conMod + total * hpPerLevel : 0

  for (const g of grantsFrom) if (g.grant.type === 'proficiency') proficient.add(g.grant.value)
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

  // ── Spellcasting ──
  const spellcasting: SpellcastingInfo[] = []
  const spellLists: Sheet['spells'] = []
  let casterLevel = 0
  let casterClasses = 0
  let pact: Sheet['pact'] = null
  let singleSlots: number[] | null = null
  for (const [cid, n] of classLevel) {
    const cls = rules.classes.get(cid)!
    const sc = cls.spellcasting
    const sub = subclassOf.get(cid)
    const always = (sub?.spells ?? [])
      .filter(s => s.mode === 'always' && s.classLevel <= n && (!s.requires || chosenOptions.has(s.requires)))
      .map(s => rules.spells.get(s.spell)).filter((s): s is SpellDef => !!s)
    const expanded = new Set((sub?.spells ?? []).filter(s => s.mode === 'expanded' && s.classLevel <= n).map(s => s.spell))
    if (!sc) {
      if (build.spells?.[cid] && (build.spells[cid].cantrips.length || build.spells[cid].spells.length)) problems.push(`${cls.name} doesn't cast spells.`)
      continue
    }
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
    const spellsAllowed = sc.mode === 'known' ? (sc.spellsKnown?.[n - 1] ?? 0)
      : sc.mode === 'prepared' ? Math.max(1, m + (sc.progression === 'half' ? Math.floor(n / 2) : n))
      : null
    const onList = (s: SpellDef) => s.classes.includes(cid) || expanded.has(s.id)
    const all = [...rules.spells.values()]
    const info: SpellcastingInfo = {
      classId: cid, className: cls.name, ability: sc.ability, mode: sc.mode,
      saveDc: 8 + profBonus + m, attackBonus: profBonus + m,
      cantripsAllowed, spellsAllowed, maxSpellLevel,
      options: {
        cantrips: all.filter(s => s.level === 0 && onList(s)).map(spellRef),
        spells: all.filter(s => s.level >= 1 && s.level <= maxSpellLevel && onList(s)).map(spellRef),
      },
    }
    spellcasting.push(info)

    const picked = build.spells?.[cid] ?? { cantrips: [], spells: [] }
    const cantrips = picked.cantrips.map(id => rules.spells.get(id))
    const spells = picked.spells.map(id => rules.spells.get(id))
    if (picked.cantrips.length > cantripsAllowed) problems.push(`${cls.name}: ${picked.cantrips.length} cantrips, but you know ${cantripsAllowed}.`)
    if (spellsAllowed != null && picked.spells.length > spellsAllowed) {
      problems.push(`${cls.name}: ${picked.spells.length} spells, but you ${sc.mode === 'prepared' ? 'can prepare' : 'know'} ${spellsAllowed}.`)
    }
    picked.cantrips.forEach((id, k) => {
      const s = cantrips[k]
      if (!s) problems.push(`${cls.name}: unknown cantrip "${id}".`)
      else if (s.level !== 0 || !onList(s)) problems.push(`${cls.name}: ${s.name} isn't a ${cls.name} cantrip.`)
    })
    picked.spells.forEach((id, k) => {
      const s = spells[k]
      if (!s) problems.push(`${cls.name}: unknown spell "${id}".`)
      else if (!onList(s)) problems.push(`${cls.name}: ${s.name} isn't on the ${cls.name} list.`)
      else if (s.level < 1 || s.level > maxSpellLevel) problems.push(`${cls.name}: ${s.name} is level ${s.level}; you can learn up to level ${maxSpellLevel}.`)
    })
    spellLists.push({
      source: cls.name,
      cantrips: cantrips.filter((s): s is SpellDef => !!s).map(spellRef),
      spells: spells.filter((s): s is SpellDef => !!s).map(spellRef),
      always: always.map(spellRef),
    })
  }
  const slots = casterClasses > 1
    ? (R.multiclassSlots[casterLevel - 1] ?? Array(9).fill(0))
    : singleSlots ?? Array(9).fill(0)

  // Spells from species and features (racial cantrips, bonus cantrips).
  for (const g of grantsFrom) {
    if (g.grant.type !== 'spell') continue
    if ((g.grant.minLevel ?? 1) <= Math.max(1, total)) known.add(g.grant.spell)
  }
  const otherSpells = [...known].map(id => rules.spells.get(id)).filter((s): s is SpellDef => !!s)
  if (otherSpells.length) {
    spellLists.push({ source: 'Other', cantrips: otherSpells.filter(s => s.level === 0).map(spellRef), spells: otherSpells.filter(s => s.level > 0).map(spellRef), always: [] })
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
    for (const s of [...l.cantrips, ...l.spells, ...l.always]) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      if (/bonus action/i.test(s.castingTime)) cheat.bonusSpells.push(s)
      else if (/reaction/i.test(s.castingTime)) cheat.reactionSpells.push(s)
    }
  }

  // Spell choices count toward completeness too.
  const spellsIncomplete = spellcasting.some(sc => {
    const picked = build.spells?.[sc.classId] ?? { cantrips: [], spells: [] }
    return picked.cantrips.length < sc.cantripsAllowed || (sc.mode === 'known' && sc.spellsAllowed != null && picked.spells.length < sc.spellsAllowed)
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
    spells: spellLists,
    cheat,
    choices,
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
      const sc = cls.spellcasting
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
  return undefined
}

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

function prereqText(c: ClassDef): string {
  const all = Object.entries(c.multiclass.prereq.all ?? {}).map(([a, n]) => `${a.toUpperCase()} ${n}`)
  const any = (c.multiclass.prereq.any ?? []).map(o => Object.entries(o).map(([a, n]) => `${a.toUpperCase()} ${n}`).join(' & '))
  return `${c.name}: ${[...all, ...(any.length ? [any.join(' or ')] : [])].join(', ')}`
}
