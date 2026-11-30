// path: shared/rules/types.ts
// The rules data model (docs/player-portal-plan.md §5). One shape for the SRD
// ruleset and for the DM's packs, so the engine never cares where an entry
// came from. Characters store ids and choices, never names.
//
// Conventions:
//   * ids are namespaced by ruleset or pack: "dnd2014:fighter", "table:owlin".
//   * `desc` is the rules text (plain text, paragraphs separated by blank lines,
//     "- " lines are list items). Text is required; mechanics are optional.
//   * skills are core ids without a namespace ("athletics"); proficiencies use
//     "skill:x", "save:str", "armor:light|medium|heavy|shields|all",
//     "weapon:simple|martial|<item>", "tool:<item>", "language:<id>".

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'
export const ABILITIES: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']
export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
}

// Where an ability shows up at the table. 'other' = free/special timing
// (Action Surge, Reckless Attack, things that happen on a rest).
export type Economy = 'action' | 'bonus' | 'reaction' | 'other'

// Templates in `summary` / `uses`: {counter:rage_count}, {mod:cha}, {prof},
// {level:fighter} (that class's level), {level} (character level).
export type Grant =
  | { type: 'action'; economy: Economy; name?: string; summary?: string; uses?: string; minLevel?: number }
  | { type: 'proficiency'; value: string }
  | { type: 'hpPerLevel'; value: number }
  | { type: 'extraAttack'; attacks: number }
  | { type: 'halfProficiency' }                       // Jack of All Trades
  | { type: 'spell'; spell: string; minLevel?: number; note?: string }  // always known, e.g. racial magic

export type ChoiceKind =
  | 'option'        // pick from `options` (fighting styles, invocations, terrains…)
  | 'asi'           // +2 to one ability or +1 to two, or a feat
  | 'skill'         // gain proficiency in skills from `from` (empty = any)
  | 'expertise'     // double proficiency in skills you're proficient in
  | 'spell'         // learn spells from `from`, or matching `filter`
  | 'abilityBonus'  // +amount to `pick` different abilities from `from`
  | 'proficiency'   // tools, languages… from `from`

export interface Choice {
  kind: ChoiceKind
  pick: number
  options?: Option[]
  from?: string[]
  amount?: number                                   // abilityBonus
  filter?: { class?: string; level?: number }       // spell: class list and spell level
  // The number of picks grows with a class counter (invocations): at each class
  // level the new picks are the counter's increase.
  pickFromCounter?: string
}

export interface Option {
  id: string
  name: string
  desc: string
  grants?: Grant[]
  prereq?: { level?: number; spell?: string; option?: string }
}

export interface Feature {
  id: string
  name: string
  desc: string
  grants?: Grant[]
  choice?: Choice
  // Shown in the summary but not as its own line (e.g. "Domain Spells" stubs).
  hidden?: boolean
  // A later version of the same feature (Bardic Inspiration d6 -> d8).
  replaces?: string[]
}

export interface SpellcastingDef {
  ability: Ability
  progression: 'full' | 'half' | 'third' | 'pact'
  // known: a fixed list (bard, ranger, warlock); prepared: choose daily from the
  // whole list (cleric, druid); spellbook: wizard.
  mode: 'known' | 'prepared' | 'spellbook'
  cantripsKnown?: number[]          // index = class level - 1
  spellsKnown?: number[]
  slots?: number[][]                // [class level - 1][spell level - 1]
  pact?: { count: number; level: number }[]
}

export interface ClassDef {
  id: string
  name: string
  hitDie: number
  subclassLevel: number
  subclassTitle: string
  savingThrows: Ability[]
  proficiencies: string[]
  skillChoice: { pick: number; from: string[] }
  multiclass: {
    prereq: { any?: Partial<Record<Ability, number>>[]; all?: Partial<Record<Ability, number>> }
    proficiencies: string[]
    skillChoice?: { pick: number; from: string[] }
  }
  spellcasting?: SpellcastingDef
  levels: Record<string, string[]>                 // class level -> feature ids
  counters?: Record<string, number[]>              // per class level
  features: Record<string, Feature>
}

export interface SubclassSpell { classLevel: number; spell: string; mode: 'always' | 'expanded'; requires?: string }

export interface SubclassDef {
  id: string
  name: string
  class: string
  levels: Record<string, string[]>
  features: Record<string, Feature>
  spells?: SubclassSpell[]
}

export interface SpeciesDef {
  id: string
  name: string
  parent?: string                                  // subspecies point at their species
  speed?: number
  size?: string
  abilityBonuses?: Partial<Record<Ability, number>>
  languages?: string[]
  features: Feature[]
  desc?: string
}

export interface BackgroundDef {
  id: string
  name: string
  proficiencies: string[]
  feature: { name: string; desc: string }
  choices?: (Choice & { id: string; name: string })[]
  desc?: string
}

export interface FeatDef {
  id: string
  name: string
  desc: string
  prereq?: { abilities?: Partial<Record<Ability, number>>; text?: string }
  grants?: Grant[]
  choice?: Choice
}

export interface SpellDef {
  id: string
  name: string
  level: number
  school: string
  castingTime: string
  range: string
  components: string
  duration: string
  ritual: boolean
  concentration: boolean
  desc: string
  higherLevels?: string
  classes: string[]
  subclasses?: string[]
}

export interface BaseAction { economy: Economy; name: string; summary: string; requires?: 'spellcasting' }

export interface RulesetDef {
  id: string
  name: string
  version: string
  attribution: string
  skills: { id: string; name: string; ability: Ability }[]
  languages: { id: string; name: string }[]
  proficiencyNames: Record<string, string>
  proficiencyBonus: number[]                       // by character level
  multiclassSlots: number[][]                      // full-caster table by caster level
  baseActions: BaseAction[]
  // The feature ids that mean "pick your subclass now", per class.
  subclassChoiceFeatures: Record<string, string>
}

export interface RulesetBundle {
  ruleset: RulesetDef
  classes: ClassDef[]
  subclasses: SubclassDef[]
  species: SpeciesDef[]
  backgrounds: BackgroundDef[]
  feats: FeatDef[]
  spells: SpellDef[]
}

// A pack adds content on top of a ruleset (homebrew, other books). Same entry
// shapes; never edits the base files.
export interface PackDef {
  id: string
  name: string
  extends: string
  version: string
  classes?: ClassDef[]
  subclasses?: SubclassDef[]
  species?: SpeciesDef[]
  backgrounds?: BackgroundDef[]
  feats?: FeatDef[]
  spells?: SpellDef[]
}

// ── A character's build: ids and choices only ────────────────────────────────

export interface BuildLevel {
  class: string
  hp?: number | null              // hit points rolled at this level; null/absent = average
  choices: Record<string, string[]>
}

export interface Build {
  ruleset: string
  species: string | null
  speciesChoices: Record<string, string[]>
  background: string | null
  backgroundChoices: Record<string, string[]>
  abilities: Record<Ability, number>             // as rolled, before any bonus
  levels: BuildLevel[]                            // character level N = levels[N-1]
  spells: Record<string, { cantrips: string[]; spells: string[] }>   // by class id
  requests?: string                               // "anything missing?" note to the DM
}

export const emptyBuild = (ruleset: string): Build => ({
  ruleset,
  species: null,
  speciesChoices: {},
  background: null,
  backgroundChoices: {},
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  levels: [],
  spells: {},
})
