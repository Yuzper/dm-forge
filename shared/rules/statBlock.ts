// path: shared/rules/statBlock.ts
// A player's build (as the engine resolves it) written as stat block values for
// their player-character page. DM Forge copies it onto the page every time it
// pulls a newly saved, finished build from the portal (electron/main/pcSheets.ts).
//
// Only what the build knows is written; AC, its note, and everything else the
// DM typed on the page stay as they are. The field names are DM Forge's
// StatBlock (src/types), kept as a plain shape here so the main process can use
// it without the renderer's types.
import { ABILITIES } from './types'
import type { Sheet, CheatEntry } from './engine'

export interface PcStatBlockPatch {
  hpDice?: { count: number; die: number; bonus: number }
  level: number
  classLevels: { cls: string; level: number }[]
  classes: string
  str: number; dex: number; con: number; int: number; wis: number; cha: number
  hp: number
  speed?: string
  savingThrows: string
  skills: string
  languages: string
  traits: { name: string; desc: string }[]
  actions: { name: string; desc: string }[]
  bonusActions: { name: string; desc: string }[]
  reactions: { name: string; desc: string }[]
  cantrips: string[]
  preparedSpells: string[]
}

const sign = (n: number) => (n >= 0 ? `+${n}` : String(n))

export function statBlockFromSheet(sheet: Sheet): PcStatBlockPatch {
  const entry = (e: CheatEntry) => ({ name: e.name, desc: e.summary + (e.uses ? ` (${e.uses})` : '') })
  const mine = (list: CheatEntry[]) => list.filter(e => e.source !== 'Rules').map(entry)
  const names = (pick: (l: Sheet['spells'][number]) => { name: string }[]) =>
    [...new Set(sheet.spells.flatMap(l => pick(l).map(s => s.name)))]
  const cap = (a: string) => a[0].toUpperCase() + a.slice(1)
  // One class: a dice formula whose average is the build's max HP (rolled HP
  // goes into the bonus), so the sheet doesn't show "50 (5d10+24)". Several
  // classes can't be written as one formula, so the old one is left alone.
  const single = /^(\d+)d(\d+)$/.exec(sheet.hitDice)
  const hpDice = single
    ? (() => { const count = Number(single[1]), die = Number(single[2]); return { count, die, bonus: sheet.hpMax - Math.floor(count * (die + 1) / 2) } })()
    : undefined
  return {
    ...(hpDice ? { hpDice } : {}),
    level: sheet.level,
    classLevels: sheet.classLevels.map(c => ({ cls: c.name, level: c.level })),
    classes: sheet.classLevels.map(c => `${c.name}${c.subclass ? ` (${c.subclass.name})` : ''} ${c.level}`).join(' / '),
    str: sheet.abilities.str.score, dex: sheet.abilities.dex.score, con: sheet.abilities.con.score,
    int: sheet.abilities.int.score, wis: sheet.abilities.wis.score, cha: sheet.abilities.cha.score,
    hp: sheet.hpMax,
    ...(sheet.speed != null ? { speed: `${sheet.speed} ft.` } : {}),
    savingThrows: ABILITIES.filter(a => sheet.savingThrows[a].proficient).map(a => `${cap(a)} ${sign(sheet.savingThrows[a].bonus)}`).join(', '),
    skills: sheet.skills.filter(s => s.proficiency === 'proficient' || s.proficiency === 'expertise').map(s => `${s.name} ${sign(s.bonus)}`).join(', '),
    languages: sheet.proficiencies.languages.join(', '),
    traits: mine(sheet.cheat.other),
    actions: mine(sheet.cheat.action),
    bonusActions: mine(sheet.cheat.bonus),
    reactions: mine(sheet.cheat.reaction),
    cantrips: names(l => l.cantrips),
    // A wizard's prepared spells once marked, otherwise the whole spellbook.
    preparedSpells: names(l => [...(l.prepared ?? l.spells), ...l.always]),
  }
}
