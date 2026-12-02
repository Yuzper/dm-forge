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

// A book id from a pack's "sources" ("XGE"), or several for something printed in
// more than one book (Booming Blade: ["SCAG", "TCE"]); it's available while any of them is on.
export type Source = string | string[]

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
  | { type: 'ability'; ability: Ability; amount: number }                // a fixed increase (Actor: +1 Cha)
  // A pool the character spends and gets back on a rest (sorcery points, ki,
  // Lay on Hands, Divine Intervention). `max` is a template, with + - * allowed
  // ("{counter:ki_points}", "{level:paladin}*5", "1+{mod:cha}"); {mod:x} is the
  // plain modifier here and the total is never below 1. `unit` follows the
  // number ("hit points"); `per` says when it comes back ("long rest").
  | { type: 'resource'; name: string; max: string; unit?: string; per?: string; note?: string; minLevel?: number }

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
  // spell: which spells qualify. No class = any class's list. `castable` = up to
  // the highest spell level this class can cast at the level the choice is made
  // (Magical Secrets); `levels` lists exact levels (Spell Mastery: 1st and 2nd);
  // `school` lists schools (Fey Touched: Divination or Enchantment).
  filter?: { class?: string; level?: number; levels?: number[]; ritual?: boolean; castable?: boolean; school?: string[] }
  // option: borrow another feature's options instead of listing them
  // (Eldritch Adept: the warlock's invocations). Someone not of that class only
  // gets the options without prerequisites.
  optionsFrom?: string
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
  // A further choice that comes with picking this option (Pact of the Tome:
  // three cantrips). Stored under the option's id, at the same level.
  choice?: Choice
  // Several further choices (Magic Initiate, Bard: two cantrips AND a 1st-level
  // spell). Each is stored under "<option id>:<choice id>", at the same level.
  choices?: NamedChoice[]
}

export type NamedChoice = Choice & { id: string; name: string }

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
  // A subclass that casts (Eldritch Knight, Arcane Trickster): the class whose
  // list it learns from ("dnd2014:wizard"; default: its own class), and the
  // schools its spells of 1st level or higher must come from, except
  // anySchool[class level - 1] of them, which may be from any school.
  list?: string
  schools?: string[]
  anySchool?: number[]
}

export interface ClassDef {
  id: string
  name: string
  source?: Source                                  // its book(s), ids in the pack's "sources"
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

// `requires`: an option id; the spell counts only once that option is picked
// (a Genie patron's kind, a Divine Soul's affinity).
export interface SubclassSpell { classLevel: number; spell: string; mode: 'always' | 'expanded'; requires?: string }

export interface SubclassDef {
  id: string
  name: string
  source?: Source                                  // its book(s), ids in the pack's "sources"
  class: string
  levels: Record<string, string[]>
  features: Record<string, Feature>
  spells?: SubclassSpell[]
  // Spellcasting of its own, for a class that has none (Eldritch Knight).
  spellcasting?: SpellcastingDef
  // More class lists the class's spells can come from (Divine Soul: the cleric's).
  spellLists?: string[]
}

export interface SpeciesDef {
  id: string
  name: string
  source?: Source                                  // its book(s), ids in the pack's "sources"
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
  source?: Source                                  // its book(s), ids in the pack's "sources"
  proficiencies: string[]
  feature: { name: string; desc: string }
  choices?: NamedChoice[]
  desc?: string
}

export interface FeatDef {
  id: string
  name: string
  source?: Source                                  // its book(s), ids in the pack's "sources"
  desc: string
  // A one-line gist, shown with the text (and in its place until it's typed in).
  summary?: string
  prereq?: {
    abilities?: Partial<Record<Ability, number>>      // all of these
    anyAbilities?: Partial<Record<Ability, number>>   // at least one (Ritual Caster: Int or Wis 13)
    proficiency?: string[]                            // any one of these ("armor:light")
    // true: can cast at least one spell (a racial spell counts); 'class': has a
    // class's Spellcasting or Pact Magic (Eldritch Adept).
    spellcasting?: boolean | 'class'
    // Any one of these species: an id, a name ("Wood Elf"), or "size:Small". A
    // subspecies counts as its parent too.
    species?: string[]
    text?: string                                     // anything else, shown but not checked
  }
  grants?: Grant[]
  choice?: Choice
  // More than one choice (Weapon Master: +1 Str or Dex, and four weapons). Each
  // is stored under "<asi key>:feat:<choice id>".
  choices?: NamedChoice[]
  // Can be taken more than once (Elemental Adept); otherwise once per character.
  repeatable?: boolean
}

export interface SpellDef {
  id: string
  name: string
  source?: Source                                  // its book(s), ids in the pack's "sources"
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
  // Other names the spell goes by: the SRD renamed some ("Acid Arrow" is
  // "Melf's Acid Arrow" in the book), and DM Forge articles use the book name.
  aliases?: string[]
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
//
// Books: any class, subclass, species, background, feat or spell may carry a
// `source` naming one of the pack's `sources` ("XGE"). The DM turns books on or
// off per campaign; an entry from a book that's off isn't offered at all.
export interface PackDef {
  id: string
  name: string
  extends: string
  version: string
  sources?: Record<string, string>                  // book id -> its name

  classes?: ClassDef[]
  subclasses?: SubclassDef[]
  species?: SpeciesDef[]
  backgrounds?: BackgroundDef[]
  feats?: FeatDef[]
  spells?: SpellDef[]
  // Names for proficiency ids the ruleset doesn't have ("tool:dragonchess-set").
  proficiencyNames?: Record<string, string>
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
  // By class id. A wizard's `spells` is the spellbook and `prepared` the part of
  // it prepared today (optional); other classes leave `prepared` out.
  spells: Record<string, { cantrips: string[]; spells: string[]; prepared?: string[] }>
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
