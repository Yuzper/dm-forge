// Puts the SRD 5.2.1 (2024) spells into DM Forge's 2024 spell list
// (src/data/spells/dnd2024.json, shared/rules/types.ts SpellDef).
//
//   1. Download the 2024 English files from https://github.com/5e-bits/5e-database
//      (src/2024/en/5e-SRD-*.json) into an empty folder, outside this repo.
//   2. Download Open5e's SRD 2024 spells
//      (https://api.open5e.com/v2/spells/?document__key=srd-2024&limit=100&page=N)
//      as spells-1.json … spells-4.json into another empty folder.
//   3. node rulesets/tools/import-srd-spells-2024.mjs <5e-database folder> <open5e folder>
//
// The two sources hold the same 339 spells. 5e-database has the book's
// paragraphs but runs its lists and tables together; Open5e has the lists and
// tables but runs paragraphs together, so each spell's text is put together
// from both. Only the SRD entries of the list are replaced; the Player's
// Handbook's other spells (source "XPHB") are edited in the list itself.
// Deterministic: the same input gives the same file. SRD 5.2.1 content is
// CC-BY-4.0 (attribution in the list's $comment and rulesets/dnd2024/ruleset.json).
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
const [dbDir, openDir] = process.argv.slice(2)
if (!dbDir || !openDir) { console.error('usage: node import-srd-spells-2024.mjs <5e-database 2024/en folder> <open5e spells folder>'); process.exit(1) }

const NS = 'dnd2024'
const warnings = []
const raw = JSON.parse(fs.readFileSync(path.join(dbDir, '5e-SRD-Spells.json'), 'utf8'))
const open = new Map()
for (const f of fs.readdirSync(openDir).filter(f => /^spells-\d+\.json$/.test(f)).sort()) {
  for (const s of JSON.parse(fs.readFileSync(path.join(openDir, f), 'utf8')).results) open.set(s.name, s)
}

// The names the Player's Handbook prints where the SRD drops a wizard's name.
const ALIASES = {
  'Acid Arrow': ["Melf's Acid Arrow"],
  'Arcane Hand': ["Bigby's Hand"],
  'Arcane Sword': ["Mordenkainen's Sword"],
  "Arcanist's Magic Aura": ["Nystul's Magic Aura"],
  'Black Tentacles': ["Evard's Black Tentacles"],
  'Faithful Hound': ["Mordenkainen's Faithful Hound"],
  'Floating Disk': ["Tenser's Floating Disk"],
  'Freezing Sphere': ["Otiluke's Freezing Sphere"],
  'Hideous Laughter': ["Tasha's Hideous Laughter"],
  'Instant Summons': ["Drawmij's Instant Summons"],
  'Irresistible Dance': ["Otto's Irresistible Dance"],
  'Magnificent Mansion': ["Mordenkainen's Magnificent Mansion"],
  'Private Sanctum': ["Mordenkainen's Private Sanctum"],
  'Resilient Sphere': ["Otiluke's Resilient Sphere"],
  'Secret Chest': ["Leomund's Secret Chest"],
  'Telepathic Bond': ["Rary's Telepathic Bond"],
  'Tiny Hut': ["Leomund's Tiny Hut"],
}

// Where one of the sources is wrong, checked against the SRD 5.2.1 PDF.
const FIXES = {
  // 5e-database printed Control Weather's text inside this one.
  'Control Water': { body: 'open5e' },
  // Both leave out the comma or the flag: the PDF says "Concentration up to 10 minutes".
  'Protection from Evil and Good': { concentration: true },
  // Lists Open5e ran together, and the sentence that follows each.
  'Private Sanctum': { edit: t => t.replace('perimeter. - Creatures', 'perimeter.\n- Creatures').replace('warded area. Casting', 'warded area.\n\nCasting') },
  'Commune with Nature': { edit: t => t.replace(/ - (?=Location|The most)/g, '\n- ').replace("area:\n- ", "area:\n\n- ").replace('water For', 'water\n\nFor') },
  // Open5e has a stray page heading at the end.
  Tsunami: { edit: t => t.replace(/\s*### U-Z Spells$/, '') },
}

// The stat blocks printed with four of the spells, as lines of text.
const STAT_BLOCKS = {
  'Animate Objects': `Animated Object. Huge or Smaller Construct, Unaligned
- AC 15; HP 10 (Medium or smaller), 20 (Large), 40 (Huge); Speed 30 ft.
- Str 16 (+3), Dex 10 (+0), Con 10 (+0), Int 3 (-4), Wis 3 (-4), Cha 1 (-5)
- Immunities: Poison, Psychic; Charmed, Exhaustion, Frightened, Paralyzed, Poisoned
- Senses: Blindsight 30 ft.; Passive Perception 6
- Languages: Understands the languages you know
- Slam. Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft. Hit: Force damage equal to 1d4 + 3 (Medium or smaller), 2d6 + 3 + your spellcasting ability modifier (Large), or 2d12 + 3 + your spellcasting ability modifier (Huge).`,
  'Find Steed': `Otherworldly Steed. Large Celestial, Fey, or Fiend (Your Choice), Neutral
- AC 10 + 1 per spell level; HP 5 + 10 per spell level (the steed has a number of Hit Dice [d10s] equal to the spell's level); Speed 60 ft., Fly 60 ft. (requires level 4+ spell)
- Str 18 (+4), Dex 12 (+1), Con 14 (+2), Int 6 (-2), Wis 12 (+1), Cha 8 (-1)
- Senses: Passive Perception 11
- Languages: Telepathy 1 mile (works only with you)
- Life Bond. When you regain Hit Points from a level 1+ spell, the steed regains the same number of Hit Points if you're within 5 feet of it.
- Otherworldly Slam. Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft. Hit: 1d8 plus the spell's level of Radiant (Celestial), Psychic (Fey), or Necrotic (Fiend) damage.
- Bonus Action: Fell Glare (Fiend Only; Recharges after a Long Rest). Wisdom Saving Throw: DC equals your spell save DC, one creature within 60 feet the steed can see. Failure: The target has the Frightened condition until the end of your next turn.
- Bonus Action: Fey Step (Fey Only; Recharges after a Long Rest). The steed teleports, along with its rider, to an unoccupied space of your choice up to 60 feet away from itself.
- Bonus Action: Healing Touch (Celestial Only; Recharges after a Long Rest). One creature within 5 feet of the steed regains a number of Hit Points equal to 2d8 plus the spell's level.`,
  'Giant Insect': `Giant Insect. Large Beast, Unaligned
- AC 11 + the spell's level; HP 30 + 10 for each spell level above 4; Speed 40 ft., Climb 40 ft., Fly 40 ft. (Wasp only)
- Str 17 (+3), Dex 13 (+1), Con 15 (+2), Int 4 (-3), Wis 14 (+2), Cha 3 (-4)
- Senses: Darkvision 60 ft.; Passive Perception 12
- Languages: Understands the languages you know
- Spider Climb. The insect can climb difficult surfaces, including along ceilings, without needing to make an ability check.
- Multiattack. The insect makes a number of attacks equal to half this spell's level (round down).
- Poison Jab. Melee Attack Roll: Bonus equals your spell attack modifier, reach 10 ft. Hit: 1d6 + 3 plus the spell's level Piercing damage plus 1d4 Poison damage.
- Web Bolt (Spider Only). Ranged Attack Roll: Bonus equals your spell attack modifier, range 60 ft. Hit: 1d10 + 3 plus the spell's level Bludgeoning damage, and the target's Speed is reduced to 0 until the start of the insect's next turn.
- Bonus Action: Venomous Spew (Centipede Only). Constitution Saving Throw: Your spell save DC, one creature the insect can see within 10 feet. Failure: The target has the Poisoned condition until the start of the insect's next turn.`,
  'Summon Dragon': `Draconic Spirit. Large Dragon, Neutral
- AC 14 + the spell's level; HP 50 + 10 for each spell level above 5; Speed 30 ft., Fly 60 ft., Swim 30 ft.
- Str 19 (+4), Dex 14 (+2), Con 17 (+3), Int 10 (+0), Wis 14 (+2), Cha 14 (+2)
- Resistances: Acid, Cold, Fire, Lightning, Poison
- Immunities: Charmed, Frightened, Poisoned
- Senses: Blindsight 30 ft., Darkvision 60 ft.; Passive Perception 12
- Languages: Draconic, understands the languages you know
- Shared Resistances. When you summon the spirit, choose one of its Resistances. You have Resistance to the chosen damage type until the spell ends.
- Multiattack. The spirit makes a number of Rend attacks equal to half the spell's level (round down), and it uses Breath Weapon.
- Rend. Melee Attack Roll: Bonus equals your spell attack modifier, reach 10 feet. Hit: 1d6 + 4 + the spell's level Piercing damage.
- Breath Weapon. Dexterity Saving Throw: DC equals your spell save DC, each creature in a 30-foot Cone. Failure: 2d6 damage of a type this spirit has Resistance to (your choice when you cast the spell). Success: Half damage.`,
}

const plain = s => s.replace(/\r/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[ \t]+/g, ' ')
// Letters and digits only: to find the same words in both sources.
const key = s => plain(s).toLowerCase().replace(/[^a-z0-9]+/g, '')

// A table as list lines: "- Very familiar: Mishap 01–05; Similar Area 06–13; …".
function tableLines(block) {
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
  const [head, , ...rows] = block.split('\n').filter(l => l.trim().startsWith('|'))
  const h = cells(head)
  return rows.map(cells).map(r => h.length === 2
    ? `- ${r[0]}: ${r[1]}`
    : `- ${r[0]}: ${r.slice(1).map((c, i) => `${h[i + 1]} ${c}`).join('; ')}`).join('\n')
}

// "Table: Omens | Omen | For Results … | |---|---| | Weal | Good | The spell …":
// a table run into one line, laid out again (header, rule, rows) with its title
// before it and the text that follows after it.
function layOutTables(text) {
  const [before, ...tables] = text.split(/\s*Table: /)
  return before + tables.map(t => {
    const [title, ...cells] = t.split('|').map(c => c.trim())
    const width = cells.indexOf('')
    const rows = []
    let i = 0
    for (; i + width <= cells.length && (i === 0 || cells[i - 1] === ''); i += width + 1) rows.push(cells.slice(i, i + width))
    return `\n\n${title}:\n\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}\n\n${cells.slice(i - 1).join(' ').trim()}`
  }).join('')
}

// Open5e's text with 5e-database's paragraph breaks put back.
function spellText(dbText, openText) {
  const starts = plain(dbText).split(/\n\s*/).map(p => p.trim()).filter(Boolean).slice(1)
  const blocks = plain(layOutTables(openText)).replace(/\*/g, '')
    // Run-in headings ("_Combat._ …") each start a paragraph.
    .replace(/\s*_([^_]+[.:])_ /g, '\n\n$1 ').replace(/_/g, '').trim().split(/\n\n+/).flatMap(b => {
    if (b.startsWith('|')) return [tableLines(b)]
    if (/^- /.test(b)) return [b.split('\n').map(l => l.trim()).join('\n')]
    // "…choose one of the following: - first - second": a list run into its sentence.
    const [lead, ...items] = b.replace(/\n/g, ' ').split(/(?<=[.:;]) - (?=[A-Z"])/)
    return [lead, ...(items.length ? [items.map(i => `- ${i.trim()}`).join('\n')] : [])]
  })
  const out = []
  for (const b of blocks) {
    if (b.startsWith('- ')) { out.push(b); continue }
    const sentences = b.split(/(?<=[.:!?]["')]?) (?=["'(]?[A-Z0-9])/)
    let cur = []
    for (const s of sentences) {
      const at = key(s)
      if (cur.length && starts.some(p => { const k = key(p); return k.startsWith(at) && at.length > 3 || at.startsWith(k) && k.length > 3 })) { out.push(cur.join(' ')); cur = [] }
      cur.push(s)
    }
    out.push(cur.join(' '))
  }
  return out.join('\n\n').trim()
}

function convert(s) {
  const o = open.get(s.name)
  if (!o) { warnings.push(`${s.name}: not in the Open5e files`); return null }
  const fix = FIXES[s.name] ?? {}
  // A cantrip's upgrade, and a few spells' higher-slot rule, close
  // 5e-database's text; the rule it has apart can run into a stat block.
  const [body, tail] = plain(s.description).split(/\s+(?:Cantrip Upgrade|Using a Higher-Level Spell Slot)\. /)
  const up = plain(o.higher_level || '').trim()
  if (!key(s.higher_level || tail || '').startsWith(key(up)) || !!up !== !!(s.higher_level || tail)) warnings.push(`${s.name}: the two sources disagree on higher levels`)
  let openText = o.desc.trim()
  if (fix.edit) openText = fix.edit(openText)
  let desc = spellText(fix.body ? '' : body, openText)
  // Nothing lost or added: the words are the same in both, tables aside.
  if (!fix.body && !/\|/.test(openText) && key(desc) !== key(body)) warnings.push(`${s.name}: the two sources' texts differ`)
  if (STAT_BLOCKS[s.name]) desc += `\n\n${STAT_BLOCKS[s.name].replace('\n- ', '\n\n- ')}`
  const concentration = fix.concentration ?? !!s.concentration
  const out = {
    id: `${NS}:${s.index}`, name: s.name, source: 'SRD', level: s.level, school: s.school.name,
    castingTime: plain(s.casting_time), range: s.range.replace(/ Component: .*$/, ''),
    components: (/ Component: (.*)$/.exec(s.range)?.[1] ?? s.components.join(', ')) + (s.material ? ` (${plain(s.material).replace(/^\(|\.$/g, '')})` : ''),
    duration: concentration ? `Concentration, ${/^up to/i.test(s.duration) ? s.duration.toLowerCase() : `up to ${s.duration.toLowerCase().replace(/^.*up to /, '')}`}` : s.duration[0].toUpperCase() + s.duration.slice(1),
    ritual: !!s.ritual, concentration, desc,
  }
  if (up) out.higherLevels = up
  out.classes = s.classes.map(c => `${NS}:${c.index}`).sort()
  if (ALIASES[s.name]) out.aliases = ALIASES[s.name]
  const oc = o.classes.map(c => c.name).sort().join(), dc = s.classes.map(c => c.name).sort().join()
  if (oc !== dc) warnings.push(`${s.name}: classes ${dc} / ${oc}`)
  if (o.level !== s.level || o.school.name !== s.school.name || o.ritual !== !!s.ritual || o.concentration !== concentration) warnings.push(`${s.name}: level, school, ritual or concentration differ`)
  return out
}

const fresh = raw.map(convert).filter(Boolean)
for (const n of Object.keys(ALIASES)) if (!fresh.some(s => s.name === n)) warnings.push(`alias for ${n}: no such spell`)

const listPath = path.join(here, '..', '..', 'src', 'data', 'spells', 'dnd2024.json')
const list = JSON.parse(fs.readFileSync(listPath, 'utf8'))
const ids = new Set(fresh.map(s => s.id))
const kept = list.spells.filter(s => s.source !== 'SRD' && !ids.has(s.id))
const order = ['id', 'name', 'source', 'level', 'school', 'castingTime', 'range', 'components', 'duration', 'ritual',
  'concentration', 'desc', 'higherLevels', 'classes', 'subclasses', 'aliases']
const ordered = s => Object.fromEntries(order.filter(k => s[k] !== undefined).map(k => [k, s[k]]))
list.spells = [...fresh, ...kept].map(ordered).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
fs.writeFileSync(listPath, JSON.stringify(list, null, 2) + '\n')

console.log(`SRD spells ${fresh.length}, other spells kept ${kept.length}`)
if (warnings.length) { console.log(`${warnings.length} warning(s):`); for (const w of warnings) console.log('  -', w) }
