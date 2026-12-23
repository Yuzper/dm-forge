// Converts the SRD 5.1 (2014) data from the 5e-database project into DM Forge's
// rules format (shared/rules/types.ts), plus the hand-written overlay in
// srd-2014-overlay.json.
//
//   1. Download the 2014 English files from https://github.com/5e-bits/5e-database
//      (src/2014/en/5e-SRD-*.json) into an empty folder, outside this repo.
//   2. node rulesets/tools/import-srd-2014.mjs <that folder> [<commit sha>]
//
// Output: rulesets/dnd2014/*.json, and the SRD spells inside the 2014 spell list
// (src/data/spells/dnd2014.json; its other spells are kept). Deterministic, so
// re-running with the same input produces no diff. SRD 5.1 content is
// CC-BY-4.0 (see ATTRIBUTION).
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
const [rawDir, commit = 'unknown'] = process.argv.slice(2)
if (!rawDir) { console.error('usage: node import-srd-2014.mjs <5e-database 2014/en folder> [commit]'); process.exit(1) }
const outDir = path.join(here, '..', 'dnd2014')

const NS = 'dnd2014'
const nsId = x => `${NS}:${x}`
// The source has a few mis-encoded apostrophes (U+FFFD).
const load = name => JSON.parse(fs.readFileSync(path.join(rawDir, `5e-SRD-${name}.json`), 'utf8').replace(/�/g, '’'))
const overlay = JSON.parse(fs.readFileSync(path.join(here, 'srd-2014-overlay.json'), 'utf8'))
const warnings = []
const usedOverlay = new Set()

const text = v => (Array.isArray(v) ? v : [v]).filter(s => typeof s === 'string' && s.trim()).map(s => s.trim()).join('\n\n')
const lastSeg = url => String(url).split('/').filter(Boolean).pop()
const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha']

// ── Proficiencies ─────────────────────────────────────────────────────────────

const rawProfs = Object.fromEntries(load('Proficiencies').map(p => [p.index, p]))
const proficiencyNames = {}
function profId(index) {
  let out
  if (index.startsWith('skill-')) out = `skill:${index.slice(6)}`
  else if (index.startsWith('saving-throw-')) out = `save:${index.slice(13)}`
  else if (['light-armor', 'medium-armor', 'heavy-armor'].includes(index)) out = `armor:${index.split('-')[0]}`
  else if (index === 'all-armor') out = 'armor:all'
  else if (index === 'shields') out = 'armor:shields'
  else if (index === 'simple-weapons') out = 'weapon:simple'
  else if (index === 'martial-weapons') out = 'weapon:martial'
  else {
    const t = (rawProfs[index]?.type || '').toLowerCase()
    out = t.includes('weapon') ? `weapon:${index}` : t.includes('armor') ? `armor:${index}` : `tool:${index}`
  }
  const name = rawProfs[index]?.name
  if (name && !proficiencyNames[out]) proficiencyNames[out] = name.replace(/^(Skill|Saving Throw): /, '')
  return out
}

// An option set's items as source indices (references) or plain strings.
function optionItems(set) {
  const from = set?.from
  if (!from) return []
  if (from.option_set_type === 'options_array') {
    return from.options.flatMap(o => {
      if (o.option_type === 'reference') return [o.item.index]
      if (o.option_type === 'ability_bonus') return [o.ability_score.index]
      if (o.option_type === 'choice') return optionItems(o.choice)
      if (typeof o === 'string') return [o]
      return []
    })
  }
  return []
}

// ── Features ─────────────────────────────────────────────────────────────────

const rawFeatures = Object.fromEntries(load('Features').map(f => [f.index, f]))
const hidden = new Set(overlay.hide)

function prereqOf(f) {
  const out = {}
  for (const p of f.prerequisites ?? []) {
    if (p.type === 'spell') out.spell = nsId(lastSeg(p.spell))
    else if (p.type === 'feature') out.option = nsId(lastSeg(p.feature))
    else if (p.type === 'level') out.level = p.level
  }
  return Object.keys(out).length ? out : undefined
}

function applyOverlay(target, extra, key) {
  if (!extra) return target
  usedOverlay.add(key)
  const { grants, hidden: h, replaces, choice } = extra
  if (grants) target.grants = grants.map(g => (g.type === 'spell' ? { ...g, spell: nsId(g.spell) } : g))
  if (h) target.hidden = true
  if (replaces) target.replaces = replaces.map(nsId)
  if (choice) target.choice = convertOverlayChoice(choice)
  return target
}

function convertOverlayChoice(c) {
  const out = { ...c }
  if (c.filter?.class) out.filter = { ...c.filter, class: nsId(c.filter.class) }
  if (c.from) out.from = c.from
  return out
}

const stripPrefix = name => name.replace(/^(Fighting Style|Eldritch Invocation|Pact Boon|Hunter's Prey|Defensive Tactics|Multiattack|Superior Hunter's Defense): /, '')

function toOption(index) {
  const f = rawFeatures[index]
  if (!f) { warnings.push(`option ${index} not found`); return null }
  const opt = { id: nsId(f.index), name: stripPrefix(f.name), desc: text(f.desc) }
  const prereq = prereqOf(f)
  if (prereq) opt.prereq = prereq
  applyOverlay(opt, overlay.features[f.index], f.index)
  return opt
}

const stringOptions = (prefix, values) => values.map(v => ({
  id: nsId(`${prefix}-${String(v).replace(/\s+/g, '-').toLowerCase()}`),
  name: String(v).replace(/\b\w/g, c => c.toUpperCase()),
  desc: '',
}))

function toFeature(index) {
  const f = rawFeatures[index]
  if (!f) { warnings.push(`feature ${index} not found`); return null }
  const out = { id: nsId(f.index), name: f.name, desc: text(f.desc) }
  const fs_ = f.feature_specific ?? {}
  if (fs_.subfeature_options) {
    out.choice = { kind: 'option', pick: fs_.subfeature_options.choose, options: optionItems(fs_.subfeature_options).map(toOption).filter(Boolean) }
  } else if (fs_.expertise_options) {
    const skills = optionItems(fs_.expertise_options).filter(i => i.startsWith('skill-')).map(i => i.slice(6))
    out.choice = { kind: 'expertise', pick: fs_.expertise_options.choose, from: skills }
  } else if (fs_.enemy_type_options) {
    out.choice = { kind: 'option', pick: fs_.enemy_type_options.choose, options: stringOptions('enemy', fs_.enemy_type_options.from.options) }
  } else if (fs_.terrain_type_options) {
    out.choice = { kind: 'option', pick: fs_.terrain_type_options.choose, options: stringOptions('terrain', fs_.terrain_type_options.from.options) }
  } else if (fs_.invocations) {
    out.choice = { kind: 'option', pick: 0, pickFromCounter: 'invocations_known', options: fs_.invocations.map(i => toOption(i.index)).filter(Boolean) }
  }
  if (/^Ability Score Improvement/.test(f.name)) out.choice = { kind: 'asi', pick: 1 }
  if (hidden.has(f.index)) out.hidden = true
  applyOverlay(out, overlay.features[f.index], f.index)
  return out
}

// ── Classes ──────────────────────────────────────────────────────────────────

const PROGRESSION = { bard: 'full', cleric: 'full', druid: 'full', sorcerer: 'full', wizard: 'full', paladin: 'half', ranger: 'half', warlock: 'pact' }
const MODE = { bard: 'known', ranger: 'known', sorcerer: 'known', warlock: 'known', cleric: 'prepared', druid: 'prepared', paladin: 'prepared', wizard: 'spellbook' }
const SUBCLASS_FEATURE = {
  barbarian: 'primal-path', bard: 'bard-college', cleric: 'divine-domain', druid: 'druid-circle',
  fighter: 'martial-archetype', monk: 'monastic-tradition', paladin: 'sacred-oath', ranger: 'ranger-archetype',
  rogue: 'roguish-archetype', sorcerer: 'sorcerous-origin', warlock: 'otherworldly-patron', wizard: 'arcane-tradition',
}

const rawLevels = load('Levels')
const rawSubclasses = load('Subclasses')
const classLevelRows = c => rawLevels.filter(l => l.class?.index === c && !l.subclass).sort((a, b) => a.level - b.level)

function prereqAbilities(mc) {
  const out = {}
  if (mc.prerequisite_options) {
    out.any = mc.prerequisite_options.from.options.map(o => ({ [o.ability_score.index]: o.minimum_score }))
  }
  if (mc.prerequisites?.length) {
    out.all = Object.fromEntries(mc.prerequisites.map(p => [p.ability_score.index, p.minimum_score]))
  }
  return out
}

const skillOf = i => (i.startsWith('skill-') ? i.slice(6) : null)

function convertClass(c) {
  const rows = classLevelRows(c.index)
  const levels = {}
  const features = {}
  const counters = {}
  for (const row of rows) {
    const ids = []
    for (const ref of row.features) {
      const f = toFeature(ref.index)
      if (!f) continue
      features[f.id] = f
      ids.push(f.id)
    }
    levels[String(row.level)] = ids
    for (const [k, v] of Object.entries(row.class_specific ?? {})) {
      if (typeof v !== 'number') continue
      ;(counters[k] ??= Array(20).fill(0))[row.level - 1] = v
    }
  }
  for (const [k, fixed] of Object.entries(overlay.counterFixes?.[c.index] ?? {})) {
    const before = JSON.stringify(counters[k])
    counters[k] = fixed
    if (before === JSON.stringify(fixed)) warnings.push(`counter fix ${c.index}.${k} is no longer needed (source now matches)`)
  }
  const subclassLevel = Math.min(...rawSubclasses.filter(s => s.class.index === c.index)
    .flatMap(s => rawLevels.filter(l => l.subclass?.index === s.index).map(l => l.level)))
  const subFeature = SUBCLASS_FEATURE[c.index]
  if (!levels[String(subclassLevel)]?.includes(nsId(subFeature))) warnings.push(`${c.index}: subclass feature ${subFeature} not at level ${subclassLevel}`)

  const skillChoice = c.proficiency_choices.find(pc => optionItems(pc).some(i => i.startsWith('skill-')))
  const out = {
    id: nsId(c.index),
    name: c.name,
    hitDie: c.hit_die,
    subclassLevel,
    subclassTitle: rawSubclasses.find(s => s.class.index === c.index)?.subclass_flavor ?? 'Subclass',
    savingThrows: c.saving_throws.map(s => s.index),
    proficiencies: c.proficiencies.filter(p => !p.index.startsWith('saving-throw-')).map(p => profId(p.index)),
    skillChoice: skillChoice
      ? { pick: skillChoice.choose, from: optionItems(skillChoice).map(skillOf).filter(Boolean) }
      : { pick: 0, from: [] },
    multiclass: {
      prereq: prereqAbilities(c.multi_classing ?? {}),
      proficiencies: (c.multi_classing?.proficiencies ?? []).map(p => profId(p.index)),
    },
    levels,
    counters,
    features,
  }
  const mcSkill = (c.multi_classing?.proficiency_choices ?? []).find(pc => optionItems(pc).some(i => i.startsWith('skill-')))
  if (mcSkill) out.multiclass.skillChoice = { pick: mcSkill.choose, from: optionItems(mcSkill).map(skillOf).filter(Boolean) }
  // Tools and instruments of the player's choice (a bard's instruments, a
  // monk's tool or instrument), for the first class and for multiclassing.
  const toolChoiceOf = list => {
    const pc = (list ?? []).find(x => { const items = optionItems(x); return items.length && !items.some(i => i.startsWith('skill-')) })
    if (!pc) return undefined
    const items = optionItems(pc)
    const types = new Set(items.map(i => rawProfs[i]?.type ?? ''))
    const word = types.size === 1 && types.has('Musical Instruments') ? `instrument${pc.choose > 1 ? 's' : ''}`
      : types.has('Musical Instruments') ? 'tool or instrument' : `tool${pc.choose > 1 ? 's' : ''}`
    return { pick: pc.choose, from: items.map(profId), name: `${c.name} ${word}` }
  }
  const toolChoice = toolChoiceOf(c.proficiency_choices)
  if (toolChoice) out.toolChoice = toolChoice
  const mcTools = toolChoiceOf(c.multi_classing?.proficiency_choices)
  if (mcTools) out.multiclass.toolChoice = mcTools

  if (PROGRESSION[c.index]) {
    const sc = {
      ability: c.spellcasting.spellcasting_ability.index,
      progression: PROGRESSION[c.index],
      mode: MODE[c.index],
    }
    const at = (row, k) => row.spellcasting?.[k] ?? 0
    if (rows.some(r => r.spellcasting?.cantrips_known != null)) sc.cantripsKnown = rows.map(r => at(r, 'cantrips_known'))
    if (MODE[c.index] === 'known') sc.spellsKnown = rows.map(r => at(r, 'spells_known'))
    const slotRow = r => Array.from({ length: 9 }, (_, i) => at(r, `spell_slots_level_${i + 1}`))
    if (PROGRESSION[c.index] === 'pact') {
      sc.pact = rows.map(r => {
        const s = slotRow(r)
        const lvl = s.findIndex(n => n > 0)
        return { count: lvl < 0 ? 0 : s[lvl], level: lvl + 1 }
      })
    } else {
      sc.slots = rows.map(slotRow)
    }
    out.spellcasting = sc
  }
  return out
}

// ── Subclasses ───────────────────────────────────────────────────────────────

function convertSubclass(s) {
  const rows = rawLevels.filter(l => l.subclass?.index === s.index).sort((a, b) => a.level - b.level)
  const levels = {}
  const features = {}
  for (const row of rows) {
    const ids = []
    for (const ref of row.features) {
      const f = toFeature(ref.index)
      if (!f) continue
      features[f.id] = f
      ids.push(f.id)
    }
    levels[String(row.level)] = ids
  }
  const isWarlock = s.class.index === 'warlock'
  const spells = (s.spells ?? []).map(sp => {
    const lvl = sp.prerequisites.find(p => p.type === 'level')
    const feat = sp.prerequisites.find(p => p.type === 'feature')
    const entry = {
      classLevel: Number(String(lvl?.index ?? '').split('-').pop()) || 1,
      spell: nsId(sp.spell.index),
      mode: isWarlock ? 'expanded' : 'always',
    }
    if (feat) entry.requires = nsId(feat.index)
    return entry
  })

  // Circle of the Land: the source has the terrain-specific spell lists but no
  // feature for choosing the terrain, so add one at druid level 3 (when circle
  // spells start), with the terrains its spell list refers to as options.
  if (s.index === 'land') {
    const terrains = [...new Set(spells.map(sp => sp.requires).filter(Boolean))]
    const feature = {
      id: nsId('circle-of-the-land-terrain'),
      name: 'Circle Spells: Your Land',
      desc: 'Your mystical connection to the land infuses you with the ability to cast certain spells. Choose the land where you became a druid; at 3rd, 5th, 7th and 9th level you gain access to its circle spells. Once you gain a circle spell, you always have it prepared, and it doesn\'t count against the number of spells you can prepare each day.',
      choice: {
        kind: 'option', pick: 1,
        options: terrains.map(t => {
          const raw = rawFeatures[t.slice(NS.length + 1)]
          return { id: t, name: (raw?.name ?? t).replace(/^Circle of the Land: /, ''), desc: '' }
        }),
      },
    }
    features[feature.id] = feature
    levels['3'] = [...(levels['3'] ?? []), feature.id]
  }

  const out = { id: nsId(s.index), name: s.name, class: nsId(s.class.index), levels, features }
  if (spells.length) out.spells = spells
  return out
}

// ── Species ──────────────────────────────────────────────────────────────────

const rawTraits = Object.fromEntries(load('Traits').map(t => [t.index, t]))

function convertTrait(index) {
  const t = rawTraits[index]
  if (!t) { warnings.push(`trait ${index} not found`); return null }
  const out = { id: nsId(t.index), name: t.name, desc: text(t.desc) }
  const grants = (t.proficiencies ?? []).map(p => ({ type: 'proficiency', value: profId(p.index) }))
  if (grants.length) out.grants = grants
  const ts = t.trait_specific ?? {}
  if (t.proficiency_choices) {
    const items = optionItems(t.proficiency_choices)
    const skills = items.map(skillOf).filter(Boolean)
    out.choice = skills.length === items.length
      ? { kind: 'skill', pick: t.proficiency_choices.choose, from: skills }
      : { kind: 'proficiency', pick: t.proficiency_choices.choose, from: items.map(profId) }
  } else if (ts.spell_options) {
    out.choice = { kind: 'spell', pick: ts.spell_options.choose, from: optionItems(ts.spell_options).map(nsId) }
  } else if (ts.subtrait_options) {
    out.choice = { kind: 'option', pick: ts.subtrait_options.choose, options: optionItems(ts.subtrait_options).map(i => convertTrait(i)).filter(Boolean) }
  } else if (t.language_options) {
    // High Elf "Extra Language": one language of your choice (empty = any).
    out.choice = { kind: 'proficiency', pick: t.language_options.choose, from: [] }
  }
  const extra = overlay.traits[t.index]
  if (extra) {
    usedOverlay.add(`trait:${t.index}`)
    out.grants = [...(out.grants ?? []), ...extra.grants.map(g => (g.type === 'spell' ? { ...g, spell: nsId(g.spell) } : g))]
  }
  return out
}

const bonuses = list => Object.fromEntries((list ?? []).map(b => [b.ability_score.index, b.bonus]))
const languageIds = list => (list ?? []).map(l => `language:${l.index}`)

function convertRace(r) {
  const features = (r.traits ?? []).filter(t => !rawTraits[t.index]?.parent).map(t => convertTrait(t.index)).filter(Boolean)
  if (r.ability_bonus_options) {
    features.unshift({
      id: nsId(`${r.index}-ability-score-increase`), name: 'Ability Score Increase',
      desc: `Increase ${r.ability_bonus_options.choose} different ability scores of your choice by 1.`,
      choice: { kind: 'abilityBonus', pick: r.ability_bonus_options.choose, amount: 1, from: optionItems(r.ability_bonus_options) },
    })
  }
  if (r.starting_proficiency_options) {
    const items = optionItems(r.starting_proficiency_options)
    features.push({
      id: nsId(`${r.index}-proficiency-choice`), name: 'Proficiency', desc: r.starting_proficiency_options.desc ?? '',
      choice: { kind: 'proficiency', pick: r.starting_proficiency_options.choose, from: items.map(profId) },
    })
  }
  if (r.language_options) {
    features.push({
      id: nsId(`${r.index}-extra-language`), name: 'Extra Language', desc: r.language_desc ?? '',
      choice: { kind: 'proficiency', pick: r.language_options.choose, from: [] },
    })
  }
  for (const p of r.starting_proficiencies ?? []) {
    features.push({ id: nsId(`${r.index}-${p.index}`), name: rawProfs[p.index]?.name ?? p.name, desc: '', hidden: true, grants: [{ type: 'proficiency', value: profId(p.index) }] })
  }
  return {
    id: nsId(r.index), name: r.name, speed: r.speed, size: r.size,
    abilityBonuses: bonuses(r.ability_bonuses), languages: languageIds(r.languages), features,
    desc: [r.age, r.size_description, r.language_desc].filter(Boolean).join('\n\n'),
  }
}

function convertSubrace(s) {
  return {
    id: nsId(s.index), name: s.name, parent: nsId(s.race.index),
    abilityBonuses: bonuses(s.ability_bonuses),
    features: (s.racial_traits ?? []).map(t => convertTrait(t.index)).filter(Boolean),
    desc: text(s.desc),
  }
}

// ── Backgrounds, feats, spells ───────────────────────────────────────────────

const rawLanguages = load('Languages')

function convertBackground(b) {
  const out = {
    id: nsId(b.index), name: b.name,
    proficiencies: (b.starting_proficiencies ?? []).map(p => profId(p.index)),
    feature: { name: b.feature?.name ?? '', desc: text(b.feature?.desc) },
  }
  if (b.language_options) {
    out.choices = [{ id: nsId(`${b.index}-languages`), name: 'Languages', kind: 'proficiency', pick: b.language_options.choose, from: [] }]
  }
  return out
}

function convertFeat(f) {
  const out = { id: nsId(f.index), name: f.name, desc: text(f.desc) }
  const abilities = Object.fromEntries((f.prerequisites ?? []).filter(p => p.ability_score).map(p => [p.ability_score.index, p.minimum_score]))
  if (Object.keys(abilities).length) out.prereq = { abilities }
  return out
}

// "Self" spells keep their area in the range, as the book prints it:
// "Self (15-foot cone)", "Self (10-foot radius)".
const AREA_WORD = { sphere: 'radius', cylinder: 'radius', cone: 'cone', line: 'line', cube: 'cube' }
function spellRange(s) {
  const a = s.area_of_effect
  if (s.range !== 'Self' || !a?.size || !AREA_WORD[a.type]) return s.range
  return `Self (${a.size}-foot ${AREA_WORD[a.type]})`
}

function convertSpell(s) {
  const comps = s.components.join(', ') + (s.material ? ` (${s.material.replace(/\.$/, '')})` : '')
  const fix = overlay.spells?.[s.index] ?? {}
  if (overlay.spells?.[s.index]) usedOverlay.add(`spell:${s.index}`)
  const out = {
    id: nsId(s.index), name: s.name, level: s.level, school: fix.school ?? s.school.name,
    castingTime: fix.castingTime ?? s.casting_time, range: fix.range ?? spellRange(s), components: comps,
    duration: s.concentration && !/^concentration/i.test(s.duration) ? `Concentration, ${s.duration.toLowerCase()}` : s.duration,
    ritual: !!s.ritual, concentration: !!s.concentration,
    desc: text(s.desc),
    classes: (s.classes ?? []).map(c => nsId(c.index)),
  }
  const hl = text(s.higher_level)
  if (hl) out.higherLevels = hl
  if (s.subclasses?.length) out.subclasses = s.subclasses.map(c => nsId(c.index))
  if (fix.aliases?.length) out.aliases = fix.aliases
  return out
}

// ── Ruleset ──────────────────────────────────────────────────────────────────

const rawClasses = load('Classes')
const wizardRows = classLevelRows('wizard')
const ruleset = {
  id: NS,
  name: 'D&D 5e (2014) — SRD 5.1',
  version: `srd-5.1+5e-database@${commit.slice(0, 7)}`,
  attribution: 'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode. Data prepared by the 5e-database project (MIT).',
  skills: load('Skills').map(s => ({ id: s.index, name: s.name, ability: s.ability_score.index })),
  languages: rawLanguages.map(l => ({ id: l.index, name: l.name })),
  proficiencyNames: {},
  proficiencyBonus: classLevelRows('fighter').map(r => r.prof_bonus),
  multiclassSlots: wizardRows.map(r => Array.from({ length: 9 }, (_, i) => r.spellcasting?.[`spell_slots_level_${i + 1}`] ?? 0)),
  baseActions: overlay.baseActions,
  subclassChoiceFeatures: Object.fromEntries(Object.entries(SUBCLASS_FEATURE).map(([c, f]) => [nsId(c), nsId(f)])),
}

const classes = rawClasses.map(convertClass)
const subclasses = rawSubclasses.map(convertSubclass)
const species = [...load('Races').map(convertRace), ...load('Subraces').map(convertSubrace)]
const backgrounds = load('Backgrounds').map(convertBackground)
const feats = load('Feats').map(convertFeat)
const spells = load('Spells').map(convertSpell).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
for (const c of rawClasses) for (const p of c.proficiencies) profId(p.index)
// Every tool, weapon and armor the SRD lists, so packs (backgrounds, feats) can
// offer "one gaming set" or "four weapons" by id and still show proper names.
for (const index of Object.keys(rawProfs).sort()) profId(index)
for (const l of rawLanguages) proficiencyNames[`language:${l.index}`] = l.name
ruleset.proficiencyNames = Object.fromEntries(Object.entries(proficiencyNames).sort(([a], [b]) => a.localeCompare(b)))

for (const k of Object.keys(overlay.features)) if (!usedOverlay.has(k)) warnings.push(`overlay feature "${k}" matched nothing`)
for (const k of Object.keys(overlay.traits)) if (!usedOverlay.has(`trait:${k}`)) warnings.push(`overlay trait "${k}" matched nothing`)
for (const k of Object.keys(overlay.spells ?? {})) if (k !== '$comment' && !usedOverlay.has(`spell:${k}`)) warnings.push(`overlay spell "${k}" matched nothing`)

fs.mkdirSync(outDir, { recursive: true })
const write = (name, data) => fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 1) + '\n')
write('ruleset.json', ruleset)
write('classes.json', classes)
write('subclasses.json', subclasses)
write('species.json', species)
write('backgrounds.json', backgrounds)
write('feats.json', feats)

// Spells live in the one 2014 spell list, src/data/spells/dnd2014.json, next to
// the non-SRD ones. Refresh only the SRD entries there; everything else in that
// file (other books, edits) is left exactly as it is.
const spellsPath = path.join(here, '..', '..', 'src', 'data', 'spells', 'dnd2014.json')
const list = JSON.parse(fs.readFileSync(spellsPath, 'utf8'))
const fresh = new Map(spells.map(s => [s.id, { ...s, source: 'SRD' }]))
const kept = list.spells.filter(s => s.source !== 'SRD' && !fresh.has(s.id))
const order = ['id', 'name', 'source', 'level', 'school', 'castingTime', 'range', 'components', 'duration', 'ritual',
  'concentration', 'desc', 'higherLevels', 'classes', 'subclasses', 'aliases']
const ordered = s => Object.fromEntries(order.filter(k => s[k] !== undefined).map(k => [k, s[k]]))
list.spells = [...fresh.values(), ...kept].map(ordered).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
fs.writeFileSync(spellsPath, JSON.stringify(list, null, 2) + '\n')

console.log(`classes ${classes.length}, subclasses ${subclasses.length}, species ${species.length}, backgrounds ${backgrounds.length}, feats ${feats.length}, spells ${spells.length}`)
if (warnings.length) { console.log(`${warnings.length} warning(s):`); for (const w of warnings) console.log('  -', w) }
