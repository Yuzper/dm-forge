// Converts the SRD 5.2.1 (2024) monsters from the 5e-database project into DM
// Forge's bestiary: src/data/monsters/dnd2024.json, one entry per monster, its
// stat block in DM Forge's StatBlock format (src/types/index.ts). The 2014 one
// has its own importer (import-srd-monsters-2014.mjs), same output.
//
//   1. Download 5e-SRD-Monsters.json (src/2024/en/) from
//      https://github.com/5e-bits/5e-database into an empty folder, outside this repo.
//   2. node rulesets/tools/import-srd-monsters-2024.mjs <that folder> [<commit sha>]
//
// srd-2024-monsters.json (next to this file) adds what that data leaves out,
// read from the SRD PDF: Initiative, creature tags, legendary action uses, and
// the creatures it splits into forms or doesn't have.
//
// Only the entries with source "SRD" are replaced; any other monsters in the
// file are kept. Deterministic, so re-running with the same input produces no
// diff. The 2024 spell list (src/data/spells/dnd2024.json) is read to check that
// every spell a monster casts resolves. SRD 5.2.1 content is CC-BY-4.0.
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
const [rawDir, commit = 'unknown'] = process.argv.slice(2)
if (!rawDir) { console.error('usage: node import-srd-monsters-2024.mjs <5e-database 2024/en folder> [commit]'); process.exit(1) }
const outFile = path.join(here, '..', '..', 'src', 'data', 'monsters', 'dnd2024.json')
const spellFile = path.join(here, '..', '..', 'src', 'data', 'spells', 'dnd2024.json')

const NS = 'dnd2024'
const ATTRIBUTION = 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. Data prepared by the 5e-database project (MIT).'

// ── Which monsters share one wiki article ──────────────────────────────────────
// As in the 2014 set: one creature at several ages, forms or ranks is one
// article with a variant each. The 2024 rules name most ranks ("Goblin
// Warrior"), so the article takes the creature's own name ("Goblin"), which is
// also what a wiki made with the 2014 set calls it.
const GROUPS = {
  Azer: ['azer-sentinel'],
  Bandit: ['bandit-captain'],
  Bugbear: ['bugbear-stalker', 'bugbear-warrior'],
  Centaur: ['centaur-trooper'],
  Cultist: ['cultist-fanatic'],
  Ghoul: ['ghast'],
  Gnoll: ['gnoll-warrior'],
  Goblin: ['goblin-minion', 'goblin-warrior', 'goblin-boss'],
  Guard: ['guard-captain'],
  Hobgoblin: ['hobgoblin-warrior', 'hobgoblin-captain'],
  Kobold: ['kobold-warrior'],
  Mage: ['archmage'],
  Merfolk: ['merfolk-skirmisher'],
  Minotaur: ['minotaur-of-baphomet'],
  Mummy: ['mummy-lord'],
  Pirate: ['pirate-captain'],
  Priest: ['priest-acolyte'],
  Sahuagin: ['sahuagin-warrior'],
  Skeleton: ['minotaur-skeleton', 'warhorse-skeleton'],
  Tough: ['tough-boss'],
  Troll: ['troll-limb'],
  Vampire: ['vampire-familiar', 'vampire-spawn'],
  Warrior: ['warrior-infantry', 'warrior-veteran'],
  Wolf: ['dire-wolf'],
  Zombie: ['ogre-zombie'],
}

// Where 5e-database is wrong, checked against the SRD 5.2.1 PDF: every other
// number and sentence agrees with it. Each gets the stat block to change.
const rename = (list, from, to) => list.map(e => (e.name === from ? { ...e, name: to } : e))
const FIXES = {
  'ancient-copper-dragon': sb => ({
    legendaryActions: sb.legendaryActions.filter(e => !e.name.startsWith('Spike'))
      .map(e => ({ ...e, desc: e.desc.replace('Mind Spike (level 4 version)', 'Mind Spike (level 5 version)') })),
  }),
  archmage: () => ({ conditionImmunities: 'Charmed (with Mind Blank)' }),
  // It has the octopus's traits, action and reaction instead of its own.
  mule: () => ({
    traits: [{ name: 'Beast of Burden', desc: 'The mule counts as one size larger for the purpose of determining its carrying capacity.' }],
    actions: [{ name: 'Hooves', desc: 'Melee Attack Roll: +4, reach 5 ft. Hit: 4 (1d4 + 2) Bludgeoning damage.' }],
    reactions: [],
  }),
  'night-hag': sb => ({ actions: rename(sb.actions, 'Nightmare Haunting (Requires Soul Bag) (1/Day)', 'Nightmare Haunting (1/Day; Requires Soul Bag)') }),
  'pirate-captain': () => ({
    bonusActions: [{ name: "Captain's Charm", desc: "Wisdom Saving Throw: DC 14, one creature the pirate can see within 30 feet. Failure: The target has the Charmed condition until the start of the pirate's next turn." }],
  }),
  'swarm-of-insects': () => ({ speed: "20 ft., climb or fly 20 ft. (GM's choice)" }),
  unicorn: sb => ({
    bonusActions: [{ name: "Unicorn's Blessing (3/Day)", desc: 'The unicorn touches another creature with its horn and casts Cure Wounds or Lesser Restoration on that creature, using the same spellcasting ability as Spellcasting.' }],
    preparedSpells: [...sb.preparedSpells, 'Cure Wounds', 'Lesser Restoration'],
  }),
  'vampire-familiar': () => ({ conditionImmunities: 'Charmed (except from its vampire master)' }),
}

// ── Load ──────────────────────────────────────────────────────────────────────

const plain = s => String(s ?? '').replace(/\r/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-')
  .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()
const all = JSON.parse(fs.readFileSync(path.join(rawDir, '5e-SRD-Monsters.json'), 'utf8'))
const { facts, extra } = JSON.parse(fs.readFileSync(path.join(here, 'srd-2024-monsters.json'), 'utf8'))
const warnings = []

const spellPack = JSON.parse(fs.readFileSync(spellFile, 'utf8'))
const spellLevels = new Map()
for (const s of spellPack.spells) for (const n of [s.name, ...(s.aliases ?? [])]) spellLevels.set(n.toLowerCase(), s.level)

// "Werewolf, Hybrid Form": the book has one block for all forms (in extra).
const raw = all.filter(m => {
  const g = /^(.+), .+ Form$/.exec(m.name)
  if (g && !extra.some(e => e.name === g[1])) warnings.push(`${m.name}: no whole block for ${g[1]}`)
  return !g
})

// ── Formatting helpers ────────────────────────────────────────────────────────

const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const signed = n => (n >= 0 ? `+${n}` : `${n}`)
const crText = cr => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr))
// The CRs DM Forge knows (src/utils/encounterBudget.ts); XP comes from CR there.
const CRS = new Set(['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))])

function hitDice(m) {
  const match = /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/.exec(m.hit_points_roll.trim())
  if (!match) { warnings.push(`${m.index}: can't read hit points roll "${m.hit_points_roll}"`); return { count: 1, die: 8, bonus: 0 } }
  return { count: Number(match[1]), die: Number(match[2]), bonus: match[3] ? Number(match[4]) * (match[3] === '-' ? -1 : 1) : 0 }
}

const SPEEDS = ['burrow', 'climb', 'fly', 'swim']
function speed(m) {
  const s = m.speed
  const parts = s.walk ? [s.walk] : []
  for (const k of SPEEDS) if (s[k]) parts.push(`${k} ${s[k]}${k === 'fly' && s.hover ? ' (hover)' : ''}`)
  for (const k of Object.keys(s)) if (!['walk', 'hover', ...SPEEDS].includes(k)) warnings.push(`${m.index}: unhandled speed ${k}`)
  return parts.join(', ') || '0 ft.'
}

function proficiencies(m, kind) {
  const prefix = kind === 'save' ? 'Saving Throw: ' : 'Skill: '
  return m.proficiencies.filter(p => p.proficiency.name.startsWith(prefix)).map(p => {
    const name = p.proficiency.name.slice(prefix.length)
    return `${kind === 'save' ? cap(name.toLowerCase()) : name} ${signed(p.value)}`
  }).join(', ')
}

const SENSES = ['blindsight', 'darkvision', 'tremorsense', 'truesight']
function senses(m) {
  const s = m.senses
  const parts = SENSES.filter(k => s[k]).map(k => `${cap(k)} ${s[k]}`)
  for (const k of Object.keys(s)) if (![...SENSES, 'passive_perception'].includes(k)) warnings.push(`${m.index}: unhandled sense ${k}`)
  return [...parts, `Passive Perception ${s.passive_perception}`].join(', ')
}

const damageList = list => (list ?? []).map(cap).join(', ')

function usageSuffix(u, where) {
  if (!u) return ''
  if (u.type === 'per day') return u.times_in_lair ? ` (${u.times}/Day, or ${u.times_in_lair}/Day in Lair)` : ` (${u.times}/Day)`
  if (u.type === 'recharge on roll') return u.min_value === 6 ? ' (Recharge 6)' : ` (Recharge ${u.min_value}–6)`
  if (u.type === 'recharge after rest') return ` (Recharges after a ${u.rest_types.map(cap).join(' or ')} Rest)`
  warnings.push(`${where}: unhandled usage ${JSON.stringify(u)}`)
  return ''
}

// "At Will: Detect Magic, Fear", "1/Day Each: …": the source has the list as
// data, apart from the text that leads into it. `level` is the level it's cast
// at, printed when that's above the spell's own.
function spellList(m, sc) {
  const groups = new Map()
  for (const s of sc.spells) {
    const k = s.usage?.type === 'at will' ? 'At Will' : s.usage?.type === 'per day' ? `${s.usage.times}/Day` : ''
    if (!k) { warnings.push(`${m.index}: ${s.name} in the spell list has no usage`); continue }
    const own = spellLevels.get(s.name.toLowerCase())
    const notes = [own != null && s.level > own ? `level ${s.level} version` : '', plain(s.notes)].filter(Boolean).join(', ')
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(`${s.name}${notes ? ` (${notes[0].toLowerCase()}${notes.slice(1)})` : ''}`)
  }
  return [...groups].map(([k, names]) => `${k}${k !== 'At Will' && names.length > 1 ? ' Each' : ''}: ${names.join(', ')}`).join('\n')
}

const entries = (m, list) => (list ?? []).map(x => {
  let desc = plain(x.desc)
  if (x.spellcasting && /:$/.test(desc)) desc += `\n${spellList(m, x.spellcasting)}`
  return { name: plain(x.name) + usageSuffix(x.usage, `${m.index}/${x.name}`), desc }
})

// Every spell the monster casts, split into cantrips and the rest. The stat
// block shows them as spell links; the entries keep the full text.
function spells(m) {
  const cantrips = [], leveled = []
  for (const a of ['special_abilities', 'actions', 'bonus_actions', 'reactions', 'legendary_actions'].flatMap(k => m[k] ?? [])) {
    for (const s of a.spellcasting?.spells ?? []) {
      const level = spellLevels.get(s.name.toLowerCase())
      if (level == null) warnings.push(`${m.index}: spell "${s.name}" isn't in the 2024 spell list`)
      const list = level === 0 ? cantrips : leveled
      if (!list.includes(s.name)) list.push(s.name)
    }
  }
  return { cantrips, preparedSpells: leveled }
}

// ── Convert ───────────────────────────────────────────────────────────────────

const ABILITIES = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' }
const ORDER = ['ac', 'acNote', 'initiative', 'hp', 'hpDice', 'speed', 'str', 'dex', 'con', 'int', 'wis', 'cha', 'savingThrows', 'skills',
  'gear', 'senses', 'languages', 'damageVulnerabilities', 'damageResistances', 'damageImmunities', 'conditionImmunities',
  'traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions', 'cantrips', 'preparedSpells']

// Adds the facts read from the PDF, checks the Hit Points, and leaves out what's
// empty (parseStatBlock fills it from DEFAULT_STATBLOCK).
function finish(name, sb) {
  const f = facts[name]
  if (!f) { warnings.push(`${name}: not in srd-2024-monsters.json`); return sb }
  const avg = Math.max(1, Math.floor(sb.hpDice.count * (sb.hpDice.die + 1) / 2) + sb.hpDice.bonus)
  if (avg !== sb.hp) warnings.push(`${name}: hit dice average ${avg}, source says ${sb.hp}`)
  const out = { ...sb, initiative: f.initiative }
  if (f.legendary) out.legendaryActions = [{ name: `Legendary Action Uses: ${f.legendary.uses}`, desc: f.legendary.text }, ...(sb.legendaryActions ?? [])]
  if (!!f.legendary !== !!sb.legendaryActions?.length) warnings.push(`${name}: legendary actions in one source only`)
  return Object.fromEntries(ORDER.filter(k => out[k] != null && out[k] !== '' && !(Array.isArray(out[k]) && !out[k].length)).map(k => [k, out[k]]))
}

function statblock(m) {
  const sb = {
    ac: m.armor_class[0].value, hp: m.hit_points, hpDice: hitDice(m), speed: speed(m),
    ...Object.fromEntries(Object.entries(ABILITIES).map(([k, long]) => [k, m[long]])),
    savingThrows: proficiencies(m, 'save'), skills: proficiencies(m, 'skill'), gear: plain(m.gear),
    senses: senses(m), languages: plain(m.languages) || 'None',
    damageVulnerabilities: damageList(m.damage_vulnerabilities), damageResistances: damageList(m.damage_resistances),
    damageImmunities: damageList(m.damage_immunities), conditionImmunities: m.condition_immunities.map(c => c.name).join(', '),
    traits: entries(m, m.special_abilities), actions: entries(m, m.actions), bonusActions: entries(m, m.bonus_actions),
    reactions: entries(m, m.reactions), legendaryActions: entries(m, m.legendary_actions), ...spells(m),
  }
  return finish(plain(m.name), { ...sb, ...FIXES[m.index]?.(sb) })
}

function groupOf(index, name) {
  const g = /^(?:Ancient|Adult|Young) (\w+) Dragon$/.exec(name) ?? /^(\w+) Dragon Wyrmling$/.exec(name)
  if (g) return `${g[1]} Dragon`
  for (const [group, members] of Object.entries(GROUPS)) if (members.includes(index) || name === group) return group
  return undefined
}

const entry = (index, name, rest, sb) => {
  if (!CRS.has(rest.cr)) warnings.push(`${index}: unknown CR ${rest.cr}`)
  const group = groupOf(index, name)
  const f = facts[name] ?? {}
  return {
    id: `${NS}:${index}`, name, source: 'SRD', ...(group ? { group } : {}),
    size: f.size ?? rest.size, type: rest.type.replace('swarm of tiny', 'swarm of Tiny'),
    ...(f.subtype ? { subtype: f.subtype.toLowerCase() } : {}), alignment: rest.alignment, cr: rest.cr, statblock: sb,
  }
}

const srd = [
  ...raw.map(m => entry(m.index, plain(m.name), { size: m.size, type: m.type, alignment: m.alignment, cr: crText(m.challenge_rating) }, statblock(m))),
  ...extra.map(e => entry(e.index, e.name, e, finish(e.name, e.statblock))),
]

for (const i of Object.keys(FIXES)) if (!raw.some(m => m.index === i)) warnings.push(`fix for ${i}: no such monster`)
const groupSizes = {}
for (const m of srd) if (m.group) groupSizes[m.group] = (groupSizes[m.group] ?? 0) + 1
for (const [group, members] of Object.entries(GROUPS)) {
  for (const idx of members) if (!srd.some(m => m.id === `${NS}:${idx}`)) warnings.push(`group ${group}: no monster "${idx}"`)
}
for (const n of Object.keys(facts)) if (!srd.some(m => m.name === n)) warnings.push(`${n}: in srd-2024-monsters.json only`)

// ── Write ─────────────────────────────────────────────────────────────────────

let existing = null
try { existing = JSON.parse(fs.readFileSync(outFile, 'utf8')) } catch { /* first run */ }
const kept = (existing?.monsters ?? []).filter(m => m.source !== 'SRD')
const keptIds = new Set(kept.map(m => m.id))
for (const m of srd) if (keptIds.has(m.id)) warnings.push(`${m.id}: a non-SRD entry has the same id; both are kept`)

const monsters = [...srd, ...kept].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'))
const out = {
  $comment: 'The D&D 5e (2024) bestiary: one entry per monster, its stat block in DM Forge\'s StatBlock format (fields left out take the defaults; parseStatBlock fills them in). SRD monsters (source "SRD") are refreshed by rulesets/tools/import-srd-monsters-2024.mjs and shouldn\'t be edited by hand; anything else is edited here. Monsters with the same "group" become one wiki creature article with a variant each.',
  id: `${NS}-monsters`,
  name: 'D&D 5e (2024) monsters',
  version: `srd-5.2.1+5e-database@${commit.slice(0, 7)}`,
  sources: { ...(existing?.sources ?? {}), SRD: 'System Reference Document 5.2.1' },
  attribution: ATTRIBUTION,
  monsters,
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n')

const grouped = Object.values(groupSizes).reduce((a, b) => a + b, 0)
const groups = Object.keys(groupSizes).length
console.log(`${srd.length} SRD monsters (${kept.length} others kept) → ${path.relative(process.cwd(), outFile)}`)
console.log(`${groups} groups hold ${grouped} of them: ${srd.length - grouped + groups} wiki articles in all`)
if (warnings.length) { console.log(`\n${warnings.length} warning(s):`); for (const w of warnings) console.log('  ' + w) }
