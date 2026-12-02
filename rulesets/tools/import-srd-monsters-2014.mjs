// Converts the SRD 5.1 (2014) monsters from the 5e-database project into DM
// Forge's bestiary: src/data/monsters/dnd2014.json, one entry per monster, its
// stat block in DM Forge's StatBlock format (src/types/index.ts).
//
//   1. Download 5e-SRD-Monsters.json (src/2014/en/) from
//      https://github.com/5e-bits/5e-database into an empty folder, outside this repo.
//   2. node rulesets/tools/import-srd-monsters-2014.mjs <that folder> [<commit sha>]
//
// Only the entries with source "SRD" are replaced; any other monsters in the
// file are kept. Deterministic, so re-running with the same input produces no
// diff. The 2014 spell list (src/data/spells/dnd2014.json) is read to check that
// every spell a monster casts resolves. SRD 5.1 content is CC-BY-4.0 (see
// ATTRIBUTION and rulesets/README.md).
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
const [rawDir, commit = 'unknown'] = process.argv.slice(2)
if (!rawDir) { console.error('usage: node import-srd-monsters-2014.mjs <5e-database 2014/en folder> [commit]'); process.exit(1) }
const outFile = path.join(here, '..', '..', 'src', 'data', 'monsters', 'dnd2014.json')
const spellFile = path.join(here, '..', '..', 'src', 'data', 'spells', 'dnd2014.json')

const NS = 'dnd2014'
const ATTRIBUTION = 'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode. Data prepared by the 5e-database project (MIT).'

// ── Which monsters share one wiki article ──────────────────────────────────────
// A creature article holds variants (the starters: Goblin → Goblin Warrior,
// Goblin Boss; Wolf → Wolf, Dire Wolf). The SRD lists the same creature at
// several ages, forms or ranks as separate monsters; these become one article.
// Distinct creatures that only share an SRD heading (giants, golems, elementals,
// mephits, demons, devils, hags) stay separate, as does each dragon colour.
//   • dragons: "<Colour> Dragon" ← Wyrmling, Young, Adult, Ancient (by pattern)
//   • shapechanger forms: "Werewolf" ← "Werewolf, Human Form", … (by pattern)
//   • the rest, listed here: group name → the source indexes that join it (the
//     monster named like the group joins it by itself).
const GROUPS = {
  Bandit: ['bandit-captain'],
  Cultist: ['cult-fanatic'],
  Ghoul: ['ghast'],
  'Giant Rat': ['giant-rat-diseased'],
  Mage: ['archmage'],
  Mummy: ['mummy-lord'],
  Skeleton: ['minotaur-skeleton', 'warhorse-skeleton'],
  Vampire: ['vampire-spawn'],
  Wolf: ['dire-wolf'],
  Zombie: ['ogre-zombie'],
}

// ── Load ──────────────────────────────────────────────────────────────────────

// The source has a few mis-encoded apostrophes (U+FFFD).
const raw = JSON.parse(fs.readFileSync(path.join(rawDir, '5e-SRD-Monsters.json'), 'utf8').replace(/�/g, '’'))
const warnings = []

let spellNames = null
try {
  const spellPack = JSON.parse(fs.readFileSync(spellFile, 'utf8'))
  spellNames = new Set()
  for (const s of spellPack.spells ?? []) {
    for (const n of [s.name, ...(s.aliases ?? [])]) spellNames.add(n.trim().toLowerCase())
  }
} catch {
  warnings.push(`no spell list at ${path.relative(process.cwd(), spellFile)}: monster spells weren't checked`)
}

// ── Formatting helpers ────────────────────────────────────────────────────────

const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const signed = n => (n >= 0 ? `+${n}` : `${n}`)
const crText = cr => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr))
// The CRs DM Forge knows (src/utils/encounterBudget.ts). XP isn't kept: the app
// derives it from CR, and the source's XP figures have a few mistakes.
const CRS = new Set(['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))])

// Armour as the SRD prints it ("studded leather", "plate").
const ARMOR_NAMES = { 'Studded Leather Armor': 'studded leather', 'Plate Armor': 'plate', 'Splint Armor': 'splint' }
const armorName = n => ARMOR_NAMES[n] ?? n.toLowerCase()

function armorClass(m) {
  const [first, ...rest] = m.armor_class
  let ac = first.value
  const plain = []        // what the armour is: "natural armor, shield"
  const situational = []  // other values: "15 with mage armor", "11 while prone"
  const describe = e => (e.type === 'natural' ? ['natural armor']
    : e.type === 'armor' ? (e.armor ?? []).map(a => armorName(a.name))
    : [])
  plain.push(...describe(first))
  if (first.desc) plain.push(first.desc)
  for (const e of rest) {
    // 5e-database splits "17 (natural armor, shield)" into natural 15 + armor 17.
    if (e.type === 'armor') { ac = e.value; plain.push(...describe(e)) }
    else if (e.type === 'spell') situational.push(`${e.value} with ${e.spell.name.toLowerCase()}`)
    else if (e.type === 'condition') situational.push(`${e.value} while ${e.condition.name.toLowerCase()}`)
    else warnings.push(`${m.index}: unhandled armor class entry ${JSON.stringify(e)}`)
  }
  return { ac, acNote: [plain.join(', '), ...situational].filter(Boolean).join('; ') }
}

function hitDice(m) {
  const match = /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/.exec(m.hit_points_roll.trim())
  if (!match) { warnings.push(`${m.index}: can't read hit points roll "${m.hit_points_roll}"`); return { count: 1, die: 8, bonus: 0 } }
  const bonus = match[3] ? Number(match[4]) * (match[3] === '-' ? -1 : 1) : 0
  return { count: Number(match[1]), die: Number(match[2]), bonus }
}

const SPEEDS = ['burrow', 'climb', 'fly', 'swim']
function speed(m) {
  const s = m.speed
  const parts = []
  if (s.walk) parts.push(s.walk)
  for (const k of SPEEDS) {
    if (s[k]) parts.push(`${k} ${s[k]}${k === 'fly' && s.hover ? ' (hover)' : ''}`)
  }
  for (const k of Object.keys(s)) {
    if (!['walk', 'hover', ...SPEEDS].includes(k)) warnings.push(`${m.index}: unhandled speed ${k}`)
  }
  return parts.join(', ') || '0 ft.'
}

function proficiencies(m, kind) {
  const prefix = kind === 'save' ? 'Saving Throw: ' : 'Skill: '
  return m.proficiencies
    .filter(p => p.proficiency.name.startsWith(prefix))
    .map(p => {
      const name = p.proficiency.name.slice(prefix.length)
      return `${kind === 'save' ? cap(name.toLowerCase()) : name} ${signed(p.value)}`
    })
    .join(', ')
}

const SENSES = ['blindsight', 'darkvision', 'tremorsense', 'truesight']
function senses(m) {
  const s = m.senses
  const parts = SENSES.filter(k => s[k]).map(k => `${cap(k)} ${s[k]}`)
  for (const k of Object.keys(s)) {
    if (![...SENSES, 'passive_perception'].includes(k)) warnings.push(`${m.index}: unhandled sense ${k}`)
  }
  parts.push(`Passive Perception ${s.passive_perception}`)
  return parts.join(', ')
}

// The SRD separates damage lists with semicolons when an item has commas of its own.
const damageList = list => {
  const items = list.map(cap)
  return items.join(items.some(i => i.includes(',')) ? '; ' : ', ')
}

function usageSuffix(u, where) {
  if (!u) return ''
  if (u.type === 'per day') return ` (${u.times}/Day)`
  if (u.type === 'recharge on roll') return u.min_value === 6 ? ' (Recharge 6)' : ` (Recharge ${u.min_value}–6)`
  if (u.type === 'recharge after rest') return ` (Recharges after a ${(u.rest_types ?? []).map(cap).join(' or ')} Rest)`
  warnings.push(`${where}: unhandled usage ${JSON.stringify(u)}`)
  return ''
}

const entries = (m, list) => (list ?? []).map(x => ({
  name: x.name + usageSuffix(x.usage, `${m.index}/${x.name}`),
  desc: String(x.desc ?? '').trim(),
}))

// Every spell the monster casts (Spellcasting and Innate Spellcasting), split
// into cantrips and the rest, in the order the source lists them. The stat
// block shows them as spell links; the trait keeps the full text.
function spells(m) {
  const cantrips = []
  const leveled = []
  for (const a of m.special_abilities ?? []) {
    for (const s of a.spellcasting?.spells ?? []) {
      if (spellNames && !spellNames.has(s.name.trim().toLowerCase())) warnings.push(`${m.index}: spell "${s.name}" isn't in the 2014 spell list`)
      const list = s.level === 0 ? cantrips : leveled
      if (!list.includes(s.name)) list.push(s.name)
    }
  }
  return { cantrips, preparedSpells: leveled }
}

// ── Convert ───────────────────────────────────────────────────────────────────

const ABILITIES = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' }

function statblock(m) {
  const { ac, acNote } = armorClass(m)
  const hpDice = hitDice(m)
  const avg = Math.max(1, Math.floor(hpDice.count * (hpDice.die + 1) / 2) + hpDice.bonus)
  if (avg !== m.hit_points) warnings.push(`${m.index}: ${m.hit_points_roll} averages ${avg}, source says ${m.hit_points}`)
  const sb = { ac, acNote, hp: m.hit_points, hpDice, speed: speed(m) }
  for (const [k, long] of Object.entries(ABILITIES)) sb[k] = m[long]
  Object.assign(sb, {
    savingThrows: proficiencies(m, 'save'),
    skills: proficiencies(m, 'skill'),
    senses: senses(m),
    languages: m.languages?.trim() || '—',
    damageVulnerabilities: damageList(m.damage_vulnerabilities),
    damageResistances: damageList(m.damage_resistances),
    damageImmunities: damageList(m.damage_immunities),
    conditionImmunities: m.condition_immunities.map(c => c.name).join(', '),
    traits: entries(m, m.special_abilities),
    actions: entries(m, m.actions),
    reactions: entries(m, m.reactions),
    legendaryActions: entries(m, m.legendary_actions),
    ...spells(m),
  })
  // Leave out what's empty: parseStatBlock fills it from DEFAULT_STATBLOCK.
  for (const [k, v] of Object.entries(sb)) {
    if (v === '' || (Array.isArray(v) && v.length === 0)) delete sb[k]
  }
  return sb
}

function groupOf(m) {
  let g = /^(?:Ancient|Adult|Young) (\w+) Dragon$/.exec(m.name) ?? /^(\w+) Dragon Wyrmling$/.exec(m.name)
  if (g) return `${g[1]} Dragon`
  g = /^(.+), .+ Form$/.exec(m.name)
  if (g) return g[1]
  for (const [group, members] of Object.entries(GROUPS)) {
    if (members.includes(m.index) || m.name === group) return group
  }
  return undefined
}

const srd = raw.map(m => {
  const cr = crText(m.challenge_rating)
  if (!CRS.has(cr)) warnings.push(`${m.index}: unknown CR ${m.challenge_rating}`)
  const out = { id: `${NS}:${m.index}`, name: m.name, source: 'SRD' }
  const group = groupOf(m)
  if (group) out.group = group
  out.size = m.size
  out.type = m.type
  if (m.subtype) out.subtype = m.subtype
  out.alignment = m.alignment
  out.cr = cr
  if (m.desc) out.desc = String(m.desc).trim()
  out.statblock = statblock(m)
  return out
})

const groupSizes = {}
for (const m of srd) if (m.group) groupSizes[m.group] = (groupSizes[m.group] ?? 0) + 1
for (const [group, members] of Object.entries(GROUPS)) {
  for (const idx of members) if (!raw.some(m => m.index === idx)) warnings.push(`group ${group}: no monster "${idx}"`)
}
for (const [g, n] of Object.entries(groupSizes)) if (n < 2) warnings.push(`group ${g} has only ${n} monster`)

// ── Write ─────────────────────────────────────────────────────────────────────

let existing = null
try { existing = JSON.parse(fs.readFileSync(outFile, 'utf8')) } catch { /* first run */ }
const kept = (existing?.monsters ?? []).filter(m => m.source !== 'SRD')
const keptIds = new Set(kept.map(m => m.id))
for (const m of srd) if (keptIds.has(m.id)) warnings.push(`${m.id}: a non-SRD entry has the same id; both are kept`)

const monsters = [...srd, ...kept].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'))
const out = {
  $comment: 'The D&D 5e (2014) bestiary: one entry per monster, its stat block in DM Forge\'s StatBlock format (fields left out take the defaults; parseStatBlock fills them in). SRD monsters (source "SRD") are refreshed by rulesets/tools/import-srd-monsters-2014.mjs and shouldn\'t be edited by hand; anything else is edited here. Monsters with the same "group" become one wiki creature article with a variant each.',
  id: `${NS}-monsters`,
  name: 'D&D 5e (2014) monsters',
  version: `srd-5.1+5e-database@${commit}`,
  sources: { ...(existing?.sources ?? {}), SRD: 'System Reference Document 5.1' },
  attribution: ATTRIBUTION,
  monsters,
}
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n')

const grouped = Object.values(groupSizes).reduce((a, b) => a + b, 0)
const groups = Object.keys(groupSizes).length
console.log(`${srd.length} SRD monsters (${kept.length} others kept) → ${path.relative(process.cwd(), outFile)}`)
console.log(`${groups} groups hold ${grouped} of them: ${srd.length - grouped + groups} wiki articles in all`)
if (warnings.length) { console.log(`\n${warnings.length} warning(s):`); for (const w of warnings) console.log('  ' + w) }
