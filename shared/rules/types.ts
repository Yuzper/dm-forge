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
// {level:fighter} (that class's level), {level} (character level), {tier} (1,
// then 2, 3 and 4 from character levels 5, 11 and 17, as cantrips grow). A
// "*5" inside the braces multiplies: {level:cleric*5}.
export type Grant =
  | { type: 'action'; economy: Economy; name?: string; summary?: string; uses?: string; minLevel?: number }
  | { type: 'proficiency'; value: string }
  // Per character level; with `class`, per level of the class it came from
  // (Draconic Resilience).
  | { type: 'hpPerLevel'; value: number; class?: true }
  | { type: 'hp'; value: number }                     // once (Boon of Fortitude: +40)
  | { type: 'speed'; value: number; minLevel?: number }   // always on (a Wood Elf's 35 feet)
  | { type: 'extraAttack'; attacks: number }
  | { type: 'halfProficiency' }                       // Jack of All Trades
  | { type: 'spell'; spell: string; minLevel?: number; note?: string }  // always known, e.g. racial magic
  // A fixed increase (Actor: +1 Cha). `max`: the score it can take the ability
  // to, when that's more than 20 (Primal Champion: 25).
  | { type: 'ability'; ability: Ability; amount: number; max?: number }
  // The ability the spells of this trait or feat are cast with (2024: chosen
  // with the lineage, or with Magic Initiate).
  | { type: 'castingAbility'; ability: Ability }
  // A pool the character spends and gets back on a rest (sorcery points, ki,
  // Lay on Hands, Divine Intervention). `max` is a template, with + - * allowed
  // ("{counter:ki_points}", "{level:paladin}*5", "1+{mod:cha}"); {mod:x} is the
  // plain modifier here and the total is never below 1. `unit` follows the
  // number ("hit points"); `per` says when it comes back ("long rest").
  | { type: 'resource'; name: string; max: string; unit?: string; per?: string; note?: string; minLevel?: number }

export type ChoiceKind =
  | 'option'        // pick from `options` (fighting styles, invocations, terrains…)
  | 'asi'           // +2 to one ability or +1 to two, or a feat
  | 'feat'          // a feat of your choice (Variant Human, Custom Lineage, a 2024 fighting style)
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
  max?: number                                      // abilityBonus: past 20, up to this (Epic Boons: 30)
  // feat: only feats of this category (a Human's Origin feat). `options` beside
  // it are choices that aren't feats (a paladin's Blessed Warrior).
  category?: FeatCategory
  // spell: which spells qualify. No class = any class's list. `castable` = up to
  // the highest spell level this class can cast at the level the choice is made
  // (Magical Secrets); `levels` lists exact levels (Spell Mastery: 1st and 2nd);
  // `school` lists schools (Fey Touched: Divination or Enchantment); `classes`
  // is any one of several classes' lists; `cap`: no higher than this level;
  // `action`: cast with an action; `damage`, `attack`, `reach`: deals damage,
  // has an attack roll, reaches 10 feet or more.
  // `mine`: only what the class already has, its cantrips (with level 0) or its
  // spellbook. Picking one teaches nothing new (Agonizing Blast, Spell Mastery).
  filter?: {
    class?: string; classes?: string[]; level?: number; levels?: number[]; cap?: number
    ritual?: boolean; castable?: boolean; school?: string[]
    action?: boolean; damage?: boolean; attack?: boolean; reach?: boolean; mine?: boolean
  }
  // spell: what's picked goes into the wizard's spellbook, free of charge, and
  // is prepared like the rest of it (Evocation Savant).
  toBook?: boolean
  // spell, with filter.mine: what's picked is always prepared from then on.
  prepares?: boolean
  // Choices with the same group can't pick the same thing (the cantrips of a
  // repeated Agonizing Blast).
  group?: string
  // abilityBonus: one ability may be picked twice (a 2024 background: +2 and
  // +1, or three +1s).
  spread?: boolean
  // option: borrow another feature's options instead of listing them
  // (Eldritch Adept: the warlock's invocations). Someone not of that class only
  // gets the options without prerequisites. With `from`, only those ids of them
  // (a rogue's weapons for Weapon Mastery).
  optionsFrom?: string
  // As many picks as the Proficiency Bonus, so one more each time it grows
  // (the 2024 Ritual Caster). `pick` is what it starts with.
  pickProf?: boolean
  // skill: a skill you're already proficient in may be picked too, and gets
  // Expertise (the 2024 Keen Mind).
  orExpertise?: boolean
  // The number of picks grows with a class counter (invocations): at each class
  // level the new picks are the counter's increase.
  pickFromCounter?: string
}

export interface Option {
  id: string
  name: string
  desc: string
  // Its book(s), for an option a pack adds to another feature (PackDef.options):
  // left out while every one of them is off.
  source?: Source
  grants?: Grant[]
  // `cantrip`: needs a cantrip of the class that deals damage; shown, not checked.
  prereq?: { level?: number; spell?: string; option?: string; cantrip?: boolean }
  // What the spells it teaches are listed under, when its name alone doesn't
  // say ("Magic Initiate (Cleric)").
  spellsAs?: string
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
  // Multiclassing: this class's levels are halved rounded UP, not down
  // (Artificer). Only with progression "half".
  roundUp?: boolean
  // known: a fixed list (bard, ranger, warlock); prepared: choose daily from the
  // whole list (cleric, druid); spellbook: wizard.
  mode: 'known' | 'prepared' | 'spellbook'
  cantripsKnown?: number[]          // index = class level - 1
  // known: how many. prepared and spellbook: how many can be prepared, from the
  // class table (2024); without it, ability modifier + level (2014).
  spellsKnown?: number[]
  // 2024: when a cantrip may be traded for another, and how much of the prepared
  // list changes after a long rest (one spell for paladins and rangers).
  cantripSwap?: 'level' | 'rest'
  restSwap?: 'all' | 'one'
  // More class lists to learn from, from this class level (2024 Magical Secrets).
  extraLists?: { from: number; lists: string[] }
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
  desc?: string                                    // what the class is about, shown when it's picked
  hitDie: number
  subclassLevel: number
  subclassTitle: string
  savingThrows: Ability[]
  proficiencies: string[]
  skillChoice: { pick: number; from: string[] }
  // Tools or instruments of the player's choice (a bard's three instruments).
  // `name` titles the pick: "Bard instruments".
  toolChoice?: { pick: number; from: string[]; name?: string }
  // What a later class gives when multiclassing into it: only part of its
  // starting proficiencies, and never its saving throws.
  multiclass: {
    prereq: { any?: Partial<Record<Ability, number>>[]; all?: Partial<Record<Ability, number>> }
    proficiencies: string[]
    skillChoice?: { pick: number; from: string[] }
    toolChoice?: { pick: number; from: string[]; name?: string }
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
  desc?: string                                    // what it's about, above its features
  // Only for these species: any one of them, by id or name; a subspecies counts
  // as its parent too (the Sword Coast Bladesinging: elves and half-elves).
  species?: string[]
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
  // Species it counts as for prerequisites, by id or name: Variant Human is a
  // species of its own but counts as Human (Prodigy).
  countsAs?: string[]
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
  feature?: { name: string; desc: string }         // 2014
  // 2024: the three abilities it can raise (one by 2 and another by 1, or all
  // three by 1), and its Origin feat. `option` settles the feat's own choice
  // (the Acolyte's Magic Initiate is the cleric's).
  abilities?: Ability[]
  feat?: { id: string; option?: string }
  choices?: NamedChoice[]
  desc?: string
}

export type FeatCategory = 'origin' | 'general' | 'fighting-style' | 'epic-boon'

export interface FeatDef {
  id: string
  name: string
  source?: Source                                  // its book(s), ids in the pack's "sources"
  desc: string
  // A one-line gist, shown with the text (and in its place until it's typed in).
  summary?: string
  category?: FeatCategory                          // 2024
  prereq?: {
    level?: number                                    // character level
    feature?: string                                  // a class feature, by name ("Fighting Style")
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
  // 2024 where the rules (and the words for them) differ: spells are "prepared"
  // rather than "known", a second class's Unarmored Defense is kept.
  edition?: '2024'
  attribution: string
  skills: { id: string; name: string; ability: Ability }[]
  languages: { id: string; name: string; rare?: boolean }[]
  // Languages every character starts with, and how many more to pick from
  // `from` (2024; in 2014 they come from the species and background).
  startingLanguages?: { fixed: string[]; pick: number; from: string[] }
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
  // More options for a class or subclass feature, or a feat, that already lists some, in the
  // ruleset or an earlier pack: feature id -> the options to add (the
  // invocations and pact boons a book adds to the warlock's). Each option may
  // carry a `source`. Anything that borrows that feature's options (Eldritch
  // Adept) gets them too.
  options?: Record<string, Option[]>
  // More classes for spells in the ruleset or an earlier pack, by book: the
  // expanded spell lists Tasha's gives each class. Each entry adds `class` to
  // every spell in `spells` while its book is on. A spell already on that
  // class's list, or not in the campaign, is skipped.
  classSpells?: { class: string; source?: Source; spells: string[] }[]
  // Optional class features (Tasha's): features a book adds to a class or a
  // subclass from the ruleset or an earlier pack. See OptionalFeatureDef.
  optionalFeatures?: OptionalFeatureDef[]
  // Names for proficiency ids the ruleset doesn't have ("tool:dragonchess-set").
  proficiencyNames?: Record<string, string>
}

// Features a book adds to a class (or to one subclass) at given class levels:
// Primal Knowledge, Steady Aim. With `replaces` (or `replacesNamed`) it takes
// the place of features the class already has, and only if the player takes
// it: the build asks once, at its lowest level, "take it or keep those". Until
// they answer, the old features stay.
export interface OptionalFeatureDef {
  id: string                                       // also where that answer is stored
  name: string
  source?: Source
  class: string
  subclass?: string                                // a subclass's feature (Primal Companion)
  desc?: string                                    // what taking it changes, for that question
  levels: Record<string, string[]>                 // class level -> ids in `features`
  features: Record<string, Feature>
  // Features it takes the place of: ids of the class's or subclass's features,
  // and/or names of any of the class's subclass features ("Divine Strike":
  // whichever domain the cleric has).
  replaces?: string[]
  replacesNamed?: string[]
  counters?: Record<string, number[]>              // more class counters its features use
}

// ── A character's build: ids and choices only ────────────────────────────────

export interface BuildLevel {
  class: string
  hp?: number | null              // hit points rolled at this level; null/absent = average
  // Feature choices by feature id, plus 'subclass', 'class-skills',
  // 'class-tools' (a bard's instruments) and, once
  // the build has `spellsByLevel`, this level's class spell picks (see
  // LEVEL_SPELL_KEYS in engine.ts): 'class-cantrips', 'class-spells' and
  // 'class-swap' ([spell given up, spell taken instead]).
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
  //
  // With `spellsByLevel` set, cantrips, spells known and spellbook spells are
  // picked level by level in `levels[].choices`, and here `cantrips` and (for
  // those) `spells` are only a copy of where the picks end up, kept for older
  // readers; the engine reads the levels. What stays here for real: a prepared
  // caster's `spells` (the ones usually prepared), a wizard's `prepared`, and
  // `copied`, the wizard spells copied from scrolls or books in play.
  // Without the flag (builds saved before December 2026) the lists here are the
  // picks, and the engine shares them out over the levels when it reads them.
  spells: Record<string, { cantrips: string[]; spells: string[]; prepared?: string[]; copied?: string[] }>
  spellsByLevel?: true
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
  spellsByLevel: true,
})
