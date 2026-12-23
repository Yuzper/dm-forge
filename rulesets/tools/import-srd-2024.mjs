// Converts the SRD 5.2.1 (2024) data from the 5e-database project into DM
// Forge's rules format (shared/rules/types.ts), plus the hand-written overlay
// (srd-2024-overlay.mjs: class tables, what each feature does, the species) and
// the invocations and Metamagic options (srd-2024-options.json), which the
// source doesn't have; both were typed in from the SRD 5.2.1 PDF.
//
//   1. Download the 2024 English files from https://github.com/5e-bits/5e-database
//      (src/2024/en/5e-SRD-*.json) into an empty folder, outside this repo.
//   2. node rulesets/tools/import-srd-2024.mjs <that folder> [<commit sha>]
//
// Output: rulesets/dnd2024/*.json. Spells and monsters have their own importers
// (import-srd-spells-2024.mjs, import-srd-monsters-2024.mjs). Deterministic, so
// re-running with the same input produces no diff. SRD 5.2.1 content is
// CC-BY-4.0 (see the attribution in ruleset.json).
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import * as O from './srd-2024-overlay.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const [rawDir, commit = 'unknown'] = process.argv.slice(2)
if (!rawDir) { console.error('usage: node import-srd-2024.mjs <5e-database 2024/en folder> [commit]'); process.exit(1) }
const outDir = path.join(here, '..', 'dnd2024')

const NS = 'dnd2024'
const ns = x => `${NS}:${x}`
const load = name => JSON.parse(fs.readFileSync(path.join(rawDir, `5e-SRD-${name}.json`), 'utf8'))
const options = JSON.parse(fs.readFileSync(path.join(here, 'srd-2024-options.json'), 'utf8'))
const spellIds = new Set(JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'src', 'data', 'spells', 'dnd2024.json'), 'utf8')).spells.map(s => s.id))
const warnings = []
const used = new Set()

// ── Text ─────────────────────────────────────────────────────────────────────

// Words the source still has cut in two where the PDF broke the line.
const CUT = ['ex- pended', 'Blud- geoning', 'Ar- mor', 'Consti- tution', 'Mar- tial', 'Great- axes', 'at- tack', 'differ- ent', 'lev- els', 'Advan- tage',
  'Ad- vantage', 'Con- stitution', 'repre- sented', 'your- self', 'Inspira- tion', 'po- tentially', 'Fea- tures', 'fin- ish', 'spellcast- ing', 'Instru- ment',
  'profi- ciency', 'In- spiration', 'dis- rupt', 'con- dition', 'tradi- tions', 'com- petence', 'suc- cess']
const straight = s => s.replace(/[’‘]/g, '\'').replace(/[“”]/g, '"')
function text(raw) {
  let s = String(raw ?? '').replace(/\r/g, '')
  for (const w of CUT) s = s.replaceAll(w, w.replace('- ', ''))
  return straight(s).replace(/([a-z,])\n\s*([a-z])/g, '$1 $2')
    .split('\n').map(x => x.trim()).filter(Boolean).join('\n\n')
    .replace(/\*\*([^*]+?)\.\*\*\s*/g, '$1. ').replace(/\*\*/g, '').replace('Shadowy form.', 'Shadowy Form.')
}

const spellId = s => { const id = ns(s); if (!spellIds.has(id)) warnings.push(`no spell "${id}"`); return id }
const grantsOf = list => list.map(g => (g.type === 'spell' ? { ...g, spell: spellId(g.spell) } : g))

// ── Weapons (for Weapon Mastery) ─────────────────────────────────────────────

const masteryText = Object.fromEntries(load('Weapon-Mastery-Properties').map(m => [m.index, text(m.description)]))
const weapons = load('Equipment').filter(e => e.mastery).map(e => {
  const cats = e.equipment_categories.map(c => c.index), props = (e.properties ?? []).map(p => p.index)
  return {
    id: ns(`mastery-${e.index}`), name: e.name, mastery: e.mastery.index,
    melee: cats.includes('melee-weapons'), rogue: cats.includes('simple-weapons') || props.includes('finesse') || props.includes('light'),
  }
}).sort((a, b) => a.name.localeCompare(b.name))
const cap = s => s[0].toUpperCase() + s.slice(1)
const masteryOptions = weapons.map(w => ({ id: w.id, name: `${w.name} (${cap(w.mastery)})`, desc: `${cap(w.mastery)}. ${masteryText[w.mastery]}` }))

// ── Choices ──────────────────────────────────────────────────────────────────

// The overlay's shorthand in full: prefixed ids, `text` as `desc`, and the
// weapon lists. `pre` goes before the ids of a species' options, which are
// kept together with every other choice of the species.
function choiceOf(c, pre = '') {
  const { only, options: opts, optionsFrom, filter, from, ...rest } = c
  const out = { ...rest }
  if (filter) out.filter = { ...filter, ...(filter.class ? { class: ns(filter.class) } : {}), ...(filter.classes ? { classes: filter.classes.map(ns) } : {}) }
  if (opts) out.options = opts.map(o => optionOf(o, pre))
  if (optionsFrom) out.optionsFrom = ns(optionsFrom)
  if (only && only !== 'all') out.from = weapons.filter(w => w[only]).map(w => w.id)
  if (from === 'skills and tools') out.from = [...skills.map(s => `skill:${s.id}`), ...TOOLS]
  else if (from) out.from = from
  return out
}
function optionOf(o, pre) {
  const { id, name, text: t, land, grants, choice, choices, ...rest } = o
  const out = { id: ns(pre + id), name: straight(name), desc: land ? landText(land) : straight(t ?? ''), ...rest }
  if (grants) out.grants = grantsOf(grants)
  if (choice) out.choice = choiceOf(choice, pre)
  if (choices) out.choices = choices.map(c => choiceOf(c, pre))
  return out
}

const spellName = new Map(JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'src', 'data', 'spells', 'dnd2024.json'), 'utf8')).spells.map(s => [s.id, s.name]))
const landText = land => Object.entries(O.LAND_SPELLS[land]).map(([lvl, list]) => `- Druid level ${lvl}: ${list.split(' ').map(s => spellName.get(ns(s))).join(', ')}`).join('\n\n')

const TOOLS = Object.keys(O.PROFICIENCY_NAMES).filter(id => id.startsWith('tool:'))
const skills = load('Skills').map(s => ({ id: s.index, name: s.name, ability: s.ability_score.index }))
const COSTS = n => `Cost: ${n} Sorcery Point${n === 1 ? '' : 's'}`

const metamagicOptions = options.metamagic.map(m => ({ id: ns(m.id), name: m.name, desc: `${COSTS(m.cost)}\n\n${straight(m.text)}` }))

const invocationOptions = options.invocations.flatMap(i => {
  const o = O.INVOCATIONS[i.id]
  if (!o) { warnings.push(`invocation ${i.id} isn't in the overlay`); return [] }
  used.add(`invocation:${i.id}`)
  const prereq = { ...(o.level ? { level: o.level } : {}), ...(o.needs ? { option: ns(o.needs) } : {}), ...(o.cantrip ? { cantrip: true } : {}) }
  const base = {
    id: ns(i.id), name: straight(i.name), desc: (i.prereq ? `Prerequisite: ${straight(i.prereq)}\n\n` : '') + straight(i.text),
    ...(Object.keys(prereq).length ? { prereq } : {}),
    ...(o.grants ? { grants: grantsOf(o.grants) } : {}),
    ...(o.choice ? { choice: choiceOf(o.choice) } : {}),
    ...(o.choices ? { choices: o.choices.map(c => choiceOf(c)) } : {}),
  }
  // Repeatable: the same again, once the one before it is taken.
  const more = Array.from({ length: o.again ?? 0 }, (_, k) => ({
    ...base, id: ns(`${i.id}-${k + 2}`), name: `${base.name} (${o.choice.kind === 'feat' ? 'another feat' : 'another cantrip'}${k ? `, ${k + 2}` : ''})`,
    prereq: { ...prereq, option: ns(k ? `${i.id}-${k + 1}` : i.id) },
  }))
  return [base, ...more]
}).sort((a, b) => (a.prereq?.level ?? 0) - (b.prereq?.level ?? 0))

// ── Features ─────────────────────────────────────────────────────────────────

const rawFeatures = Object.fromEntries(load('Features').map(f => [f.index, f]))

function featureOf(index) {
  const o = O.FEATURES[index] ?? {}
  if (O.FEATURES[index]) used.add(index)
  const source = o.from ?? index
  const raw = rawFeatures[source]
  if (!raw && !(o.name && o.text)) { warnings.push(`feature ${index} not found`); return null }
  if (raw) used.add(`raw:${source}`)
  const desc = typeof o.text === 'string' ? straight(o.text) : typeof o.text === 'function' ? straight(o.text(text(raw.description))) : text(raw.description)
  const out = { id: ns(index), name: straight(o.name ?? raw.name), desc }
  if (o.hidden) out.hidden = true
  if (o.replaces) out.replaces = o.replaces.map(ns)
  if (o.grants) out.grants = grantsOf(o.grants)
  if (o.mastery) out.choice = { kind: 'option', pick: 0, pickFromCounter: o.counter, options: masteryOptions }
  else if (o.metamagic) out.choice = { kind: 'option', pick: 0, pickFromCounter: o.counter, options: metamagicOptions }
  else if (o.invocations) out.choice = { kind: 'option', pick: 0, pickFromCounter: o.counter, options: invocationOptions }
  else if (o.choice) {
    out.choice = choiceOf(o.choice)
    if (o.counter) Object.assign(out.choice, { pick: 0, pickFromCounter: o.counter })
    else if (o.pick) out.choice.pick = o.pick
  }
  return out
}

// ── Classes ──────────────────────────────────────────────────────────────────

const rawClasses = load('Classes')
const prereqOf = p => p

function classOf(index) {
  const c = O.CLASSES[index]
  const name = rawClasses.find(x => x.index === index).name
  const levels = {}, features = {}
  const put = (lvl, f) => { if (!f) return; features[f.id] = f; (levels[lvl] ??= []).push(f.id) }
  for (const [lvl, ids] of Object.entries(c.levels)) {
    for (const id of ids) {
      if (id === 'asi' || id === 'boon') {
        const raw = rawFeatures[`${index}-${id === 'asi' ? 'ability-score-improvement' : 'epic-boon'}`]
        used.add(`raw:${raw.index}`)
        put(lvl, { id: ns(id === 'asi' ? `${index}-asi-${lvl}` : `${index}-epic-boon`), name: id === 'asi' ? 'Ability Score Improvement' : 'Epic Boon',
          desc: text(raw.description), choice: { kind: 'asi', pick: 1 } })
      } else put(lvl, featureOf(`${index}-${id}`))
    }
  }
  const choose = ([pick, from]) => ({ pick, from: from ?? skills.map(s => s.id) })
  const tools = ([pick, from, label]) => ({ pick, from, name: label })
  return {
    id: ns(index), name, hitDie: c.hitDie, subclassLevel: 3, subclassTitle: 'Subclass', savingThrows: c.saves,
    proficiencies: c.proficiencies, skillChoice: choose(c.skills), ...(c.tools ? { toolChoice: tools(c.tools) } : {}),
    multiclass: {
      prereq: prereqOf(c.prereq), proficiencies: c.multiclass.proficiencies,
      ...(c.multiclass.skills ? { skillChoice: choose(c.multiclass.skills) } : {}),
      ...(c.multiclass.tools ? { toolChoice: tools(c.multiclass.tools) } : {}),
    },
    levels, ...(c.counters ? { counters: c.counters } : {}), features,
    ...(c.spellcasting ? { spellcasting: { ...c.spellcasting, ...(c.spellcasting.extraLists ? { extraLists: { ...c.spellcasting.extraLists, lists: c.spellcasting.extraLists.lists.map(ns) } } : {}) } } : {}),
  }
}

// ── Subclasses ───────────────────────────────────────────────────────────────

// The level a feature comes at, whichever way the source writes it.
const levelOf = f => Number(typeof f.level === 'number' ? f.level : f.level?.level ?? String(f.level?.index ?? f.level?.url ?? '').match(/(\d+)\D*$/)?.[1])

function subclassOf(s) {
  const own = Object.values(rawFeatures).filter(f => f.subclass?.index === s.index)
  const levels = {}, features = {}
  for (const raw of own) {
    const f = featureOf(raw.index)
    const lvl = s.features.find(x => straight(x.name) === straight(raw.name))?.level ?? levelOf(raw)
    features[f.id] = f
    ;(levels[lvl] ??= []).push(f.id)
  }
  for (const [lvl, ids] of Object.entries(O.SUBCLASS_EXTRA[s.index] ?? {})) {
    for (const id of ids) { const f = featureOf(id); features[f.id] = f; (levels[lvl] ??= []).push(f.id) }
  }
  const spells = Object.entries(O.SUBCLASS_SPELLS[s.index] ?? {}).flatMap(([lvl, list]) => list.split(' ').map(x => ({ classLevel: Number(lvl), spell: spellId(x), mode: 'always' })))
  if (s.index === 'circle-of-the-land') {
    for (const [land, byLevel] of Object.entries(O.LAND_SPELLS)) {
      for (const [lvl, list] of Object.entries(byLevel)) for (const x of list.split(' ')) spells.push({ classLevel: Number(lvl), spell: spellId(x), mode: 'always', requires: ns(`land-${land}`) })
    }
  }
  return {
    id: ns(s.index), name: s.name, class: ns(s.class.index), desc: `${text(s.summary)}.\n\n${text(s.description)}`,
    levels: Object.fromEntries(Object.entries(levels).sort(([a], [b]) => a - b)), features, ...(spells.length ? { spells } : {}),
  }
}

// ── Species, backgrounds, feats ──────────────────────────────────────────────

function speciesOf([index, s]) {
  const pre = `${index}-`
  const size = s.size ? `${s.size} (${s.height})` : 'Medium or Small, chosen when you select this species'
  return {
    id: ns(index), name: s.name, speed: s.speed, ...(s.size ? { size: s.size } : {}),
    features: s.traits.map(t => ({
      id: ns(pre + t.id), name: straight(t.name), desc: straight(t.text),
      ...(t.grants ? { grants: grantsOf(t.grants) } : {}),
      ...(t.choice ? { choice: choiceOf(t.choice, pre) } : {}),
    })),
    desc: `Creature type: Humanoid. Size: ${size}. Speed: ${s.speed} feet.`,
  }
}

function backgroundOf([index, b]) {
  const id = ns(index)
  return {
    id, name: b.name, abilities: b.abilities, feat: { id: ns(b.feat.id), ...(b.feat.option ? { option: ns(b.feat.option) } : {}) },
    proficiencies: [...b.skills.map(s => `skill:${s}`), ...(b.tool ? [b.tool] : [])],
    ...(b.toolChoice ? { choices: [{ id: `${id}-tool`, name: b.toolChoice[0], kind: 'proficiency', pick: 1, from: b.toolChoice[1] }] } : {}),
    desc: `Equipment: ${b.equipment}`,
  }
}

// The source gives every Epic Boon the same ability increase; two are narrower.
const FEAT_TEXT = {
  'boon-of-irresistible-offense': t => t.replace('Increase one ability score of your choice by 1', 'Increase your Strength or Dexterity score by 1'),
  'boon-of-spell-recall': t => t.replace('Increase one ability score of your choice by 1', 'Increase your Intelligence, Wisdom, or Charisma score by 1'),
}
function featOf(f) {
  const o = O.FEATS[f.index]
  // It's the choice itself (+2, or +1 twice), not one of the feats beside it.
  if (f.index === 'ability-score-improvement') return null
  if (!o) { warnings.push(`feat ${f.index} isn't in the overlay`); return null }
  used.add(`feat:${f.index}`)
  const desc = (FEAT_TEXT[f.index] ?? (t => t))(text(f.description)) + (f.repeatable ? `\n\nRepeatable. ${text(f.repeatable)}` : '')
  return {
    id: ns(f.index), name: o.name ?? straight(f.name), desc, category: o.category,
    ...(o.prereq ? { prereq: o.prereq } : {}), ...(o.grants ? { grants: grantsOf(o.grants) } : {}),
    ...(o.choice ? { choice: choiceOf(o.choice) } : {}), ...(o.repeatable ? { repeatable: true } : {}),
  }
}

// ── Output ───────────────────────────────────────────────────────────────────

const languages = load('Languages').map(l => ({ id: l.index, name: straight(l.name), ...(O.STANDARD_LANGUAGES.includes(l.index) ? {} : { rare: true }) }))
const ruleset = {
  id: NS,
  name: 'D&D 5e (2024) — SRD 5.2.1',
  version: `srd-5.2.1+5e-database@${commit.slice(0, 7)}`,
  edition: '2024',
  attribution: 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. Data prepared by the 5e-database project (MIT).',
  skills, languages,
  startingLanguages: { fixed: ['language:common'], pick: 2, from: O.STANDARD_LANGUAGES.filter(l => l !== 'common').map(l => `language:${l}`) },
  proficiencyNames: Object.fromEntries([
    ...Object.entries(O.PROFICIENCY_NAMES), ...skills.map(s => [`skill:${s.id}`, s.name]), ...languages.map(l => [`language:${l.id}`, l.name]),
  ].sort(([a], [b]) => a.localeCompare(b))),
  proficiencyBonus: Array.from({ length: 20 }, (_, i) => 2 + Math.floor(i / 4)),
  multiclassSlots: O.MULTICLASS_SLOTS,
  baseActions: O.BASE_ACTIONS,
  subclassChoiceFeatures: Object.fromEntries(Object.keys(O.CLASSES).map(c => [ns(c), ns(`${c}-subclass`)])),
}

const classes = Object.keys(O.CLASSES).map(classOf)
const subclasses = load('Subclasses').map(subclassOf)
const species = Object.entries(O.SPECIES).map(speciesOf)
const backgrounds = Object.entries(O.BACKGROUNDS).map(backgroundOf)
const feats = load('Feats').map(featOf).filter(Boolean)

for (const k of Object.keys(O.FEATURES)) if (!used.has(k)) warnings.push(`overlay feature "${k}" matched nothing`)
for (const k of Object.keys(O.INVOCATIONS)) if (!used.has(`invocation:${k}`)) warnings.push(`overlay invocation "${k}" matched nothing`)
for (const k of Object.keys(O.FEATS)) if (!used.has(`feat:${k}`)) warnings.push(`overlay feat "${k}" matched nothing`)
for (const k of Object.keys(rawFeatures)) if (!used.has(`raw:${k}`)) warnings.push(`source feature "${k}" isn't used`)

fs.mkdirSync(outDir, { recursive: true })
const write = (name, data) => fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(data, null, 1) + '\n')
write('ruleset', ruleset)
write('classes', classes)
write('subclasses', subclasses)
write('species', species)
write('backgrounds', backgrounds)
write('feats', feats)
console.log(`classes ${classes.length}, subclasses ${subclasses.length}, species ${species.length}, backgrounds ${backgrounds.length}, feats ${feats.length}`)
for (const w of [...new Set(warnings)]) console.log('WARNING', w)
