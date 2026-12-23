// What the source data can't say about the SRD 5.2.1 classes, species, feats and
// backgrounds, for import-srd-2024.mjs: the class tables (typed in from the PDF,
// because the source's differ from it in places), what each feature does at the
// table (uses, actions, choices), and the species, whose text the source cuts up.
// Short names here get the "dnd2024:" prefix in the importer.

// ── Shorthand ────────────────────────────────────────────────────────────────

const act = (economy, summary, more = {}) => ({ type: 'action', economy, summary, ...more })
const action = (s, m) => act('action', s, m)
const bonus = (s, m) => act('bonus', s, m)
const reaction = (s, m) => act('reaction', s, m)
const other = (s, m) => act('other', s, m)
const prof = value => ({ type: 'proficiency', value })
const spell = (id, note, more = {}) => ({ type: 'spell', spell: id, ...(note ? { note } : {}), ...more })
const pool = (name, max, per, note, more = {}) => ({ type: 'resource', name, max, per, ...(note ? { note } : {}), ...more })
const ONE_BACK = 'You get one back on a short rest.'
const row = s => s.trim().split(/\s+/).map(Number)

// ── Proficiencies ────────────────────────────────────────────────────────────

export const ARTISAN = ['alchemists-supplies', 'brewers-supplies', 'calligraphers-supplies', 'carpenters-tools', 'cartographers-tools', 'cobblers-tools',
  'cooks-utensils', 'glassblowers-tools', 'jewelers-tools', 'leatherworkers-tools', 'masons-tools', 'painters-supplies', 'potters-tools', 'smiths-tools',
  'tinkers-tools', 'weavers-tools', 'woodcarvers-tools'].map(x => `tool:${x}`)
export const GAMING = ['dice', 'dragonchess', 'playing-cards', 'three-dragon-ante'].map(x => `tool:${x}`)
export const INSTRUMENTS = ['bagpipes', 'drum', 'dulcimer', 'flute', 'horn', 'lute', 'lyre', 'pan-flute', 'shawm', 'viol'].map(x => `tool:${x}`)
export const OTHER_TOOLS = ['disguise-kit', 'forgery-kit', 'herbalism-kit', 'navigators-tools', 'poisoners-kit', 'thieves-tools'].map(x => `tool:${x}`)

export const PROFICIENCY_NAMES = {
  'armor:light': 'Light armor', 'armor:medium': 'Medium armor', 'armor:heavy': 'Heavy armor', 'armor:shields': 'Shields',
  'weapon:simple': 'Simple weapons', 'weapon:martial': 'Martial weapons',
  'weapon:martial-light': 'Martial weapons with the Light property',
  'weapon:martial-finesse-light': 'Martial weapons with the Finesse or Light property',
  'tool:alchemists-supplies': 'Alchemist\'s Supplies', 'tool:brewers-supplies': 'Brewer\'s Supplies', 'tool:calligraphers-supplies': 'Calligrapher\'s Supplies',
  'tool:carpenters-tools': 'Carpenter\'s Tools', 'tool:cartographers-tools': 'Cartographer\'s Tools', 'tool:cobblers-tools': 'Cobbler\'s Tools',
  'tool:cooks-utensils': 'Cook\'s Utensils', 'tool:glassblowers-tools': 'Glassblower\'s Tools', 'tool:jewelers-tools': 'Jeweler\'s Tools',
  'tool:leatherworkers-tools': 'Leatherworker\'s Tools', 'tool:masons-tools': 'Mason\'s Tools', 'tool:painters-supplies': 'Painter\'s Supplies',
  'tool:potters-tools': 'Potter\'s Tools', 'tool:smiths-tools': 'Smith\'s Tools', 'tool:tinkers-tools': 'Tinker\'s Tools', 'tool:weavers-tools': 'Weaver\'s Tools',
  'tool:woodcarvers-tools': 'Woodcarver\'s Tools',
  'tool:dice': 'Dice', 'tool:dragonchess': 'Dragonchess', 'tool:playing-cards': 'Playing Cards', 'tool:three-dragon-ante': 'Three-Dragon Ante',
  'tool:bagpipes': 'Bagpipes', 'tool:drum': 'Drum', 'tool:dulcimer': 'Dulcimer', 'tool:flute': 'Flute', 'tool:horn': 'Horn', 'tool:lute': 'Lute',
  'tool:lyre': 'Lyre', 'tool:pan-flute': 'Pan Flute', 'tool:shawm': 'Shawm', 'tool:viol': 'Viol',
  'tool:disguise-kit': 'Disguise Kit', 'tool:forgery-kit': 'Forgery Kit', 'tool:herbalism-kit': 'Herbalism Kit', 'tool:navigators-tools': 'Navigator\'s Tools',
  'tool:poisoners-kit': 'Poisoner\'s Kit', 'tool:thieves-tools': 'Thieves\' Tools',
  'save:str': 'STR', 'save:dex': 'DEX', 'save:con': 'CON', 'save:int': 'INT', 'save:wis': 'WIS', 'save:cha': 'CHA',
}

export const STANDARD_LANGUAGES = ['common', 'common-sign-language', 'draconic', 'dwarvish', 'elvish', 'giant', 'gnomish', 'goblin', 'halfling', 'orc']

export const BASE_ACTIONS = [
  { economy: 'action', name: 'Attack', summary: 'Make one attack with a weapon or an Unarmed Strike (more with Extra Attack). An Unarmed Strike can grapple or shove instead of dealing damage.' },
  { economy: 'action', name: 'Magic', summary: 'Cast a spell with a casting time of an action, or use a feature or magic item that needs the Magic action.' },
  { economy: 'action', name: 'Dash', summary: 'Gain extra movement equal to your Speed this turn.' },
  { economy: 'action', name: 'Disengage', summary: 'Your movement doesn\'t provoke Opportunity Attacks for the rest of the turn.' },
  { economy: 'action', name: 'Dodge', summary: 'Until your next turn, attacks by anyone you can see have Disadvantage against you, and you have Advantage on DEX saves.' },
  { economy: 'action', name: 'Help', summary: 'Give an ally Advantage on their next check with a skill or tool you\'re proficient in, or on the next attack against an enemy within 5 ft of you.' },
  { economy: 'action', name: 'Hide', summary: 'DC 15 Dexterity (Stealth) check while heavily obscured or behind Three-Quarters or Total Cover. You\'re Invisible while hidden.' },
  { economy: 'action', name: 'Influence', summary: 'Urge a creature to do something; if it hesitates, make a Charisma check or a Wisdom (Animal Handling) check.' },
  { economy: 'action', name: 'Ready', summary: 'Choose a trigger and an action (or a spell, or a move) to take as a Reaction when it happens.' },
  { economy: 'action', name: 'Search', summary: 'Make a Wisdom check to notice something: Insight, Medicine, Perception or Survival.' },
  { economy: 'action', name: 'Study', summary: 'Make an Intelligence check to recall or work out something: Arcana, History, Investigation, Nature or Religion.' },
  { economy: 'action', name: 'Utilize', summary: 'Use an object that needs an action.' },
  { economy: 'bonus', name: 'Light weapon attack', summary: 'After attacking with a Light weapon, attack with a different Light weapon (no ability modifier to its damage).' },
  { economy: 'reaction', name: 'Opportunity Attack', summary: 'One melee attack when a creature you can see leaves your reach.' },
]

// ── Classes ──────────────────────────────────────────────────────────────────

const FULL_SLOTS = [[2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]]
const HALF_SLOTS = [[2], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2], [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1],
  [4, 3, 3, 2], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2]]
const pad = rows => rows.map(r => [...r, ...Array(9 - r.length).fill(0)])
export const MULTICLASS_SLOTS = pad(FULL_SLOTS)

const PREPARED = row('4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22')
const HALF_PREPARED = row('2 3 4 5 6 6 7 7 9 9 10 10 11 11 12 12 14 14 15 15')
const CANTRIPS = n => Array.from({ length: 20 }, (_, i) => n + (i >= 3 ? 1 : 0) + (i >= 9 ? 1 : 0))
// The same number from each class level on: steps({ 1: 2, 5: 3 }).
const steps = map => Array.from({ length: 20 }, (_, i) => Object.entries(map).reduce((n, [lvl, v]) => (i + 1 >= Number(lvl) ? v : n), 0))

const full = (ability, mode, cantrips, more = {}) => ({
  ability, progression: 'full', mode, cantripsKnown: CANTRIPS(cantrips), spellsKnown: PREPARED, cantripSwap: 'level', slots: pad(FULL_SLOTS), ...more,
})
const half = ability => ({ ability, progression: 'half', roundUp: true, mode: 'prepared', spellsKnown: HALF_PREPARED, restSwap: 'one', slots: pad(HALF_SLOTS) })

const SKILLS = {
  barbarian: ['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'],
  ranger: ['animal-handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'],
  rogue: ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'persuasion', 'sleight-of-hand', 'stealth'],
}
const ALL_ARMOR = ['armor:light', 'armor:medium', 'armor:heavy', 'armor:shields']
const MEDIUM = ['armor:light', 'armor:medium', 'armor:shields']
const WEAPONS = ['weapon:simple', 'weapon:martial']

// `levels`: the class table's features, by the source's index without the class
// name. "asi" and "boon" are Ability Score Improvement and Epic Boon; "subclass"
// the level the subclass is picked at.
export const CLASSES = {
  barbarian: {
    hitDie: 12, saves: ['str', 'con'], prereq: { all: { str: 13 } },
    proficiencies: [...MEDIUM, ...WEAPONS], skills: [2, SKILLS.barbarian],
    multiclass: { proficiencies: ['weapon:martial', 'armor:shields'] },
    counters: {
      rage_count: row('2 2 3 3 3 4 4 4 4 4 4 5 5 5 5 5 6 6 6 6'), rage_damage: row('2 2 2 2 2 2 2 2 3 3 3 3 3 3 3 4 4 4 4 4'),
      weapon_mastery: row('2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4'), brutal_strike_dice: steps({ 9: 1, 17: 2 }),
    },
    levels: {
      1: ['rage', 'unarmored-defense', 'weapon-mastery'], 2: ['danger-sense', 'reckless-attack'], 3: ['subclass', 'primal-knowledge'], 4: ['asi'],
      5: ['extra-attack', 'fast-movement'], 7: ['feral-instinct', 'instinctive-pounce'], 8: ['asi'], 9: ['brutal-strike'], 11: ['relentless-rage'],
      12: ['asi'], 13: ['improved-brutal-strike-1'], 15: ['persistent-rage'], 16: ['asi'], 17: ['improved-brutal-strike-2'], 18: ['indomitable-might'],
      19: ['boon'], 20: ['primal-champion'],
    },
  },
  bard: {
    hitDie: 8, saves: ['dex', 'cha'], prereq: { all: { cha: 13 } },
    proficiencies: ['armor:light', 'weapon:simple'], skills: [3, null], tools: [3, INSTRUMENTS, 'Bard instruments'],
    multiclass: { proficiencies: ['armor:light'], skills: [1, null], tools: [1, INSTRUMENTS, 'Bard instrument'] },
    counters: { bardic_die: steps({ 1: 6, 5: 8, 10: 10, 15: 12 }) },
    spellcasting: full('cha', 'known', 2, { extraLists: { from: 10, lists: ['cleric', 'druid', 'wizard'] } }),
    levels: {
      1: ['bardic-inspiration', 'spellcasting'], 2: ['expertise', 'jack-of-all-trades'], 3: ['subclass'], 4: ['asi'], 5: ['font-of-inspiration'],
      7: ['countercharm'], 8: ['asi'], 9: ['expertise-2'], 10: ['magical-secrets'], 12: ['asi'], 16: ['asi'], 18: ['superior-inspiration'], 19: ['boon'],
      20: ['words-of-creation'],
    },
  },
  cleric: {
    hitDie: 8, saves: ['wis', 'cha'], prereq: { all: { wis: 13 } },
    proficiencies: [...MEDIUM, 'weapon:simple'], skills: [2, ['history', 'insight', 'medicine', 'persuasion', 'religion']],
    multiclass: { proficiencies: MEDIUM },
    counters: { channel_divinity: steps({ 2: 2, 6: 3, 18: 4 }), divine_spark: steps({ 2: 1, 7: 2, 13: 3, 18: 4 }), divine_strike: steps({ 7: 1, 14: 2 }) },
    spellcasting: full('wis', 'prepared', 3, { restSwap: 'all' }),
    levels: {
      1: ['spellcasting', 'divine-order'], 2: ['channel-divinity'], 3: ['subclass'], 4: ['asi'], 5: ['sear-undead'], 7: ['blessed-strikes'], 8: ['asi'],
      10: ['divine-intervention'], 12: ['asi'], 14: ['improved-blessed-strikes'], 16: ['asi'], 19: ['boon'], 20: ['greater-divine-intervention'],
    },
  },
  druid: {
    hitDie: 8, saves: ['int', 'wis'], prereq: { all: { wis: 13 } },
    proficiencies: ['armor:light', 'armor:shields', 'weapon:simple', 'tool:herbalism-kit'],
    skills: [2, ['animal-handling', 'arcana', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival']],
    multiclass: { proficiencies: ['armor:light', 'armor:shields'] },
    counters: { wild_shape: steps({ 2: 2, 6: 3, 17: 4 }), wild_shape_forms: steps({ 2: 4, 4: 6, 8: 8 }), primal_strike: steps({ 7: 1, 15: 2 }), lands_aid: steps({ 3: 2, 10: 3, 14: 4 }) },
    spellcasting: full('wis', 'prepared', 2, { restSwap: 'all' }),
    levels: {
      1: ['spellcasting', 'druidic', 'primal-order'], 2: ['wild-shape', 'wild-companion'], 3: ['subclass'], 4: ['asi'], 5: ['wild-resurgence'],
      7: ['elemental-fury'], 8: ['asi'], 12: ['asi'], 15: ['improved-elemental-fury'], 16: ['asi'], 18: ['beast-spells'], 19: ['boon'], 20: ['archdruid'],
    },
  },
  fighter: {
    hitDie: 10, saves: ['str', 'con'], prereq: { any: [{ str: 13 }, { dex: 13 }] },
    proficiencies: [...ALL_ARMOR, ...WEAPONS],
    skills: [2, ['acrobatics', 'animal-handling', 'athletics', 'history', 'insight', 'intimidation', 'persuasion', 'perception', 'survival']],
    multiclass: { proficiencies: [...MEDIUM, 'weapon:martial'] },
    counters: {
      second_wind: row('2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4'), weapon_mastery: row('3 3 3 4 4 4 4 4 4 5 5 5 5 5 5 6 6 6 6 6'),
      action_surge: steps({ 2: 1, 17: 2 }), indomitable: steps({ 9: 1, 13: 2, 17: 3 }),
    },
    levels: {
      1: ['fighting-style', 'second-wind', 'weapon-mastery'], 2: ['action-surge', 'tactical-mind'], 3: ['subclass'], 4: ['asi'],
      5: ['extra-attack', 'tactical-shift'], 6: ['asi'], 8: ['asi'], 9: ['indomitable', 'tactical-master'], 11: ['two-extra-attacks'], 12: ['asi'],
      13: ['studied-attacks'], 14: ['asi'], 16: ['asi'], 19: ['boon'], 20: ['three-extra-attacks'],
    },
  },
  monk: {
    hitDie: 8, saves: ['str', 'dex'], prereq: { all: { dex: 13, wis: 13 } },
    proficiencies: ['weapon:simple', 'weapon:martial-light'], skills: [2, ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth']],
    tools: [1, [...ARTISAN, ...INSTRUMENTS], 'Monk tool or instrument'],
    multiclass: { proficiencies: [] },
    counters: {
      martial_arts_die: steps({ 1: 6, 5: 8, 11: 10, 17: 12 }), focus_points: row('0 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20'),
      unarmored_movement: steps({ 2: 10, 6: 15, 10: 20, 14: 25, 18: 30 }), flurry_strikes: steps({ 2: 2, 10: 3 }),
    },
    levels: {
      1: ['martial-arts', 'unarmored-defense'], 2: ['monks-focus', 'unarmored-movement', 'uncanny-metabolism'], 3: ['deflect-attacks', 'subclass'],
      4: ['asi', 'slow-fall'], 5: ['extra-attack', 'stunning-strike'], 6: ['empowered-strikes'], 7: ['evasion'], 8: ['asi'], 9: ['acrobatic-movement'],
      10: ['heightened-focus', 'self-restoration'], 12: ['asi'], 13: ['deflect-energy'], 14: ['disciplined-survivor'], 15: ['perfect-focus'], 16: ['asi'],
      18: ['superior-defense'], 19: ['boon'], 20: ['body-and-mind'],
    },
  },
  paladin: {
    hitDie: 10, saves: ['wis', 'cha'], prereq: { all: { str: 13, cha: 13 } },
    proficiencies: [...ALL_ARMOR, ...WEAPONS], skills: [2, ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion']],
    multiclass: { proficiencies: [...MEDIUM, 'weapon:martial'] },
    counters: { channel_divinity: steps({ 3: 2, 11: 3 }), aura_range: steps({ 6: 10, 18: 30 }) },
    spellcasting: half('cha'),
    levels: {
      1: ['lay-on-hands', 'spellcasting', 'weapon-mastery'], 2: ['fighting-style', 'paladins-smite'], 3: ['channel-divinity', 'subclass'], 4: ['asi'],
      5: ['extra-attack', 'faithful-steed'], 6: ['aura-of-protection'], 8: ['asi'], 9: ['abjure-foes'], 10: ['aura-of-courage'], 11: ['radiant-strikes'],
      12: ['asi'], 14: ['restoring-touch'], 16: ['asi'], 18: ['aura-expansion'], 19: ['boon'],
    },
  },
  ranger: {
    hitDie: 10, saves: ['str', 'dex'], prereq: { all: { dex: 13, wis: 13 } },
    proficiencies: [...MEDIUM, ...WEAPONS], skills: [3, SKILLS.ranger],
    multiclass: { proficiencies: [...MEDIUM, 'weapon:martial'], skills: [1, SKILLS.ranger] },
    counters: { favored_enemy: steps({ 1: 2, 5: 3, 9: 4, 13: 5, 17: 6 }) },
    spellcasting: half('wis'),
    levels: {
      1: ['spellcasting', 'favored-enemy', 'weapon-mastery'], 2: ['deft-explorer', 'deft-explorer-languages', 'fighting-style'], 3: ['subclass'], 4: ['asi'],
      5: ['extra-attack'], 6: ['roving'], 8: ['asi'], 9: ['expertise'], 10: ['tireless'], 12: ['asi'], 13: ['relentless-hunter'], 14: ['natures-veil'],
      16: ['asi'], 17: ['precise-hunter'], 18: ['feral-senses'], 19: ['boon'], 20: ['foe-slayer'],
    },
  },
  rogue: {
    hitDie: 8, saves: ['dex', 'int'], prereq: { all: { dex: 13 } },
    proficiencies: ['armor:light', 'weapon:simple', 'weapon:martial-finesse-light', 'tool:thieves-tools'], skills: [4, SKILLS.rogue],
    multiclass: { proficiencies: ['armor:light', 'tool:thieves-tools'], skills: [1, SKILLS.rogue] },
    counters: { sneak_attack: Array.from({ length: 20 }, (_, i) => Math.ceil((i + 1) / 2)) },
    levels: {
      1: ['expertise', 'sneak-attack', 'thieves-cant', 'weapon-mastery'], 2: ['cunning-action'], 3: ['subclass', 'steady-aim'], 4: ['asi'],
      5: ['cunning-strike', 'uncanny-dodge'], 6: ['expertise-2'], 7: ['evasion', 'reliable-talent'], 8: ['asi'], 10: ['asi'], 11: ['improved-cunning-strike'],
      12: ['asi'], 14: ['devious-strikes'], 15: ['slippery-mind'], 16: ['asi'], 18: ['elusive'], 19: ['boon'], 20: ['stroke-of-luck'],
    },
  },
  sorcerer: {
    hitDie: 6, saves: ['con', 'cha'], prereq: { all: { cha: 13 } },
    proficiencies: ['weapon:simple'], skills: [2, ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion']],
    multiclass: { proficiencies: [] },
    counters: { sorcery_points: row('0 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20'), metamagic: steps({ 2: 2, 10: 4, 17: 6 }) },
    spellcasting: full('cha', 'known', 4, { spellsKnown: [2, 4, ...PREPARED.slice(2)] }),
    levels: {
      1: ['spellcasting', 'innate-sorcery'], 2: ['font-of-magic', 'metamagic'], 3: ['subclass'], 4: ['asi'], 5: ['sorcerous-restoration'],
      7: ['sorcery-incarnate'], 8: ['asi'], 12: ['asi'], 16: ['asi'], 19: ['boon'], 20: ['arcane-apotheosis'],
    },
  },
  warlock: {
    hitDie: 8, saves: ['wis', 'cha'], prereq: { all: { cha: 13 } },
    proficiencies: ['armor:light', 'weapon:simple'], skills: [2, ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion']],
    multiclass: { proficiencies: ['armor:light'] },
    counters: { invocations: row('1 3 3 3 5 5 6 6 7 7 7 8 8 8 9 9 9 10 10 10') },
    spellcasting: {
      ability: 'cha', progression: 'pact', mode: 'known', cantripsKnown: CANTRIPS(2), cantripSwap: 'level',
      spellsKnown: row('2 3 4 5 6 7 8 9 10 10 11 11 12 12 13 13 14 14 15 15'),
      pact: Array.from({ length: 20 }, (_, i) => ({ count: i === 0 ? 1 : i < 10 ? 2 : i < 16 ? 3 : 4, level: Math.min(5, Math.ceil((i + 1) / 2)) })),
    },
    levels: {
      1: ['eldritch-invocations', 'pact-magic'], 2: ['magical-cunning'], 3: ['subclass'], 4: ['asi'], 8: ['asi'], 9: ['contact-patron'],
      11: ['mystic-arcanum-6'], 12: ['asi'], 13: ['mystic-arcanum-7'], 15: ['mystic-arcanum-8'], 16: ['asi'], 17: ['mystic-arcanum-9'], 19: ['boon'],
      20: ['eldritch-master'],
    },
  },
  wizard: {
    hitDie: 6, saves: ['int', 'wis'], prereq: { all: { int: 13 } },
    proficiencies: ['weapon:simple'], skills: [2, ['arcana', 'history', 'insight', 'investigation', 'medicine', 'nature', 'religion']],
    multiclass: { proficiencies: [] },
    counters: { arcane_recovery: Array.from({ length: 20 }, (_, i) => Math.ceil((i + 1) / 2)) },
    spellcasting: full('int', 'spellbook', 3, { cantripSwap: 'rest', restSwap: 'all', spellsKnown: row('4 5 6 7 9 10 11 12 14 15 16 16 17 18 19 21 22 23 24 25') }),
    levels: {
      1: ['spellcasting', 'ritual-adept', 'arcane-recovery'], 2: ['scholar'], 3: ['subclass'], 4: ['asi'], 5: ['memorize-spell'], 8: ['asi'], 12: ['asi'],
      16: ['asi'], 18: ['spell-mastery-1', 'spell-mastery-2'], 19: ['boon'], 20: ['signature-spells'],
    },
  },
}

// ── Weapon Mastery ───────────────────────────────────────────────────────────

// One list, on the fighter's feature; the other classes borrow from it.
const masteryFor = only => ({ choice: { kind: 'option', optionsFrom: 'fighter-weapon-mastery', only } })

// ── Class features ───────────────────────────────────────────────────────────

const spellsOf = (cls, level, pick = 1) => ({ kind: 'spell', pick, filter: { class: cls, level } })
const expertise = (pick, from) => ({ choice: { kind: 'expertise', pick, ...(from ? { from } : {}) } })
const twoAttacks = { grants: [{ type: 'extraAttack', attacks: 2 }] }
const CD_USE = 'Channel Divinity'

// By the feature's index. `from`: the source feature whose text it uses; `text`
// replaces or corrects that text; `counter` makes the picks grow with a column
// of the class table.
export const FEATURES = {
  // Barbarian
  'barbarian-rage': { grants: [
    bonus('Advantage on STR checks and saves, +{counter:rage_damage} damage with STR attacks, and Resistance to Bludgeoning, Piercing and Slashing. No spells or Concentration. Each turn, keep it going with an attack, a save you force, or a Bonus Action.', { uses: '{counter:rage_count} uses' }),
    pool('Rage', '{counter:rage_count}', 'long rest', ONE_BACK)] },
  'barbarian-weapon-mastery': { ...masteryFor('melee'), counter: 'weapon_mastery' },
  'barbarian-reckless-attack': { grants: [other('On your first attack of the turn: Advantage on STR attacks until your next turn, but attacks against you have Advantage too.')] },
  'barbarian-primal-knowledge': { choice: { kind: 'skill', pick: 1, from: SKILLS.barbarian },
    grants: [other('While raging: make Acrobatics, Intimidation, Perception, Stealth or Survival checks with Strength.')] },
  'barbarian-extra-attack': twoAttacks,
  'barbarian-instinctive-pounce': { grants: [other('As you enter your Rage: move up to half your Speed.')] },
  'barbarian-brutal-strike': { grants: [other('With Reckless Attack: give up Advantage on one STR attack; if it hits, +{counter:brutal_strike_dice}d10 damage and a Brutal Strike effect.')] },
  'barbarian-relentless-rage': { grants: [other('At 0 HP while raging: DC 10 CON save to have {level:barbarian*2} HP instead. The DC rises by 5 each time until a rest.')] },
  'barbarian-persistent-rage': { grants: [other('When you roll Initiative: regain all uses of Rage.', { uses: '1/long rest' })] },
  'barbarian-primal-champion': { grants: [{ type: 'ability', ability: 'str', amount: 4, max: 25 }, { type: 'ability', ability: 'con', amount: 4, max: 25 }] },
  'berserker-frenzy': { grants: [other('While raging, with Reckless Attack: your first STR hit on your turn deals +{counter:rage_damage}d6.')] },
  'berserker-retaliation': { grants: [reaction('When a creature within 5 ft damages you: one melee attack against it.')] },
  'berserker-intimidating-presence': { grants: [bonus('Creatures you choose within 30 ft: WIS save or Frightened for 1 minute (they save again each turn). A use of Rage buys this back.', { uses: '1/long rest' })] },

  // Bard
  'bard-bardic-inspiration': { grants: [
    bonus('Give a creature within 60 ft a d{counter:bardic_die}: within the hour it can add it to a D20 Test it just failed.', { uses: '{mod:cha} uses' }),
    pool('Bardic Inspiration', '{mod:cha}', 'long rest')] },
  'bard-expertise': { ...expertise(2), text: 'You gain Expertise (see "Rules Glossary") in two of your skill proficiencies of your choice. Performance and Persuasion are recommended if you have proficiency in them.' },
  'bard-expertise-2': { name: 'Expertise', ...expertise(2), text: 'You gain Expertise in two more of your skill proficiencies of your choice.' },
  'bard-jack-of-all-trades': { grants: [{ type: 'halfProficiency' }] },
  'bard-font-of-inspiration': { grants: [pool('Bardic Inspiration', '{mod:cha}', 'short rest', 'A spell slot also buys one back.')] },
  'bard-countercharm': { grants: [reaction('You or a creature within 30 ft fails a save against being Charmed or Frightened: it rerolls with Advantage.')] },
  'bard-superior-inspiration': { grants: [other('When you roll Initiative with fewer than two Bardic Inspiration left: you have two.')] },
  'bard-words-of-creation': { grants: [spell('power-word-heal'), spell('power-word-kill')] },
  'lore-bonus-proficiencies': { choice: { kind: 'skill', pick: 3, from: [] } },
  'lore-cutting-words': { grants: [reaction('A creature within 60 ft makes a damage roll, or succeeds on an attack or check: spend a Bardic Inspiration and subtract the die.')] },
  'lore-magical-discoveries': { choice: { kind: 'spell', pick: 2, filter: { classes: ['cleric', 'druid', 'wizard'], castable: true } } },
  'lore-peerless-skill': { grants: [other('You fail a check or an attack roll: spend a Bardic Inspiration and add the die (not spent if you still fail).')] },

  // Cleric
  'cleric-divine-order': { choice: { kind: 'option', pick: 1, options: [
    { id: 'cleric-protector', name: 'Protector', text: 'Trained for battle, you gain proficiency with Martial weapons and training with Heavy armor.', grants: [prof('weapon:martial'), prof('armor:heavy')] },
    { id: 'cleric-thaumaturge', name: 'Thaumaturge', text: 'You know one extra cantrip from the Cleric spell list. In addition, your mystical connection to the divine gives you a bonus to your Intelligence (Arcana or Religion) checks. The bonus equals your Wisdom modifier (minimum of +1).', choice: spellsOf('cleric', 0) }] } },
  'cleric-channel-divinity': { grants: [
    pool('Channel Divinity (Cleric)', '{counter:channel_divinity}', 'long rest', ONE_BACK),
    action('One creature within 30 ft: heal it {counter:divine_spark}d8 + {mod:wis}, or it takes that much Necrotic or Radiant damage (CON save, half).', { name: 'Divine Spark', uses: CD_USE }),
    action('Undead you choose within 30 ft: WIS save or Frightened and Incapacitated for 1 minute, fleeing you. Damage ends it.', { name: 'Turn Undead', uses: CD_USE })] },
  'cleric-sear-undead': { grants: [other('Undead that fail the save against Turn Undead also take {mod:wis}d8 Radiant damage.')] },
  'cleric-blessed-strikes': { choice: { kind: 'option', pick: 1, options: [
    { id: 'cleric-divine-strike', name: 'Divine Strike', text: 'Once on each of your turns when you hit a creature with an attack roll using a weapon, you can cause the target to take an extra 1d8 Necrotic or Radiant damage (your choice).',
      grants: [other('Once on your turn, a weapon hit deals +{counter:divine_strike}d8 Necrotic or Radiant damage.')] },
    { id: 'cleric-potent-spellcasting', name: 'Potent Spellcasting', text: 'Add your Wisdom modifier to the damage you deal with any Cleric cantrip.' }] } },
  'cleric-divine-intervention': { grants: [action('Cast any Cleric spell of level 5 or lower (not one cast as a Reaction) without a slot or Material components.', { uses: '1/long rest' })] },
  'life-domain-spells': { hidden: true },
  'life-preserve-life': { grants: [action('Split {level:cleric*5} HP among Bloodied creatures within 30 ft, each up to half its maximum.', { uses: CD_USE })] },
  'life-blessed-healer': { grants: [other('When a spell cast with a slot heals someone else, you regain 2 + the slot\'s level HP.')] },

  // Druid
  'druid-druidic': { grants: [prof('language:druidic'), spell('speak-with-animals')] },
  'druid-primal-order': { choice: { kind: 'option', pick: 1, options: [
    { id: 'druid-magician', name: 'Magician', text: 'You know one extra cantrip from the Druid spell list. In addition, your mystical connection to nature gives you a bonus to your Intelligence (Arcana or Nature) checks. The bonus equals your Wisdom modifier (minimum bonus of +1).', choice: spellsOf('druid', 0) },
    { id: 'druid-warden', name: 'Warden', text: 'Trained for battle, you gain proficiency with Martial weapons and training with Medium armor.', grants: [prof('weapon:martial'), prof('armor:medium')] }] } },
  'druid-wild-shape': { grants: [
    bonus('Take a Beast form you know ({counter:wild_shape_forms} known) for half your druid level in hours, with {level:druid} Temporary HP. No spellcasting in it.', { uses: '{counter:wild_shape} uses' }),
    pool('Wild Shape', '{counter:wild_shape}', 'long rest', ONE_BACK)],
    text: t => t.replace(/Beast Shapes\s+Druid Level \/[\s\S]*?8 \/ 8 \/ 1 \/ Yes/, '- Druid level 2: 4 known forms, Challenge Rating up to 1/4, no Fly Speed\n\n- Druid level 4: 6 known forms, Challenge Rating up to 1/2, no Fly Speed\n\n- Druid level 8: 8 known forms, Challenge Rating up to 1, a Fly Speed allowed') },
  'druid-wild-companion': { grants: [action('Spend a spell slot or a use of Wild Shape: cast Find Familiar without Material components. The familiar is Fey and leaves when you finish a long rest.')] },
  'druid-wild-resurgence': { grants: [
    other('Once on your turn, out of Wild Shapes: spend a spell slot for a use of it.'),
    other('Spend a Wild Shape for a level 1 spell slot.', { name: 'Wild Resurgence: spell slot', uses: '1/long rest' })] },
  'druid-elemental-fury': { choice: { kind: 'option', pick: 1, options: [
    { id: 'druid-potent-spellcasting', name: 'Potent Spellcasting', text: 'Add your Wisdom modifier to the damage you deal with any Druid cantrip.' },
    { id: 'druid-primal-strike', name: 'Primal Strike', text: 'Once on each of your turns when you hit a creature with an attack roll using a weapon or a Beast form\'s attack in Wild Shape, you can cause the target to take an extra 1d8 Cold, Fire, Lightning, or Thunder damage (choose when you hit).',
      grants: [other('Once on your turn, a weapon or Beast form hit deals +{counter:primal_strike}d8 Cold, Fire, Lightning or Thunder damage.')] }] } },
  'druid-archdruid': { grants: [
    other('When you roll Initiative with no Wild Shape left: regain one use.', { name: 'Evergreen Wild Shape' }),
    other('Turn uses of Wild Shape into one spell slot, 2 spell levels for each use.', { name: 'Nature Magician', uses: '1/long rest' })] },
  'land-circle-of-the-land-spells': {
    text: 'Whenever you finish a Long Rest, choose one type of land: arid, polar, temperate, or tropical. Consult the table below that corresponds to the chosen type; you have the spells listed for your Druid level and lower prepared.',
    choice: { kind: 'option', pick: 1, options: ['arid', 'polar', 'temperate', 'tropical'].map(l => ({ id: `land-${l}`, name: `${l[0].toUpperCase()}${l.slice(1)} Land`, land: l })) } },
  'land-lands-aid': { grants: [action('Spend a Wild Shape: in a 10-ft radius within 60 ft, creatures you choose take {counter:lands_aid}d6 Necrotic damage (CON save, half) and one creature regains {counter:lands_aid}d6 HP.')] },
  'land-natural-recovery': { grants: [
    other('Cast one of your prepared Circle Spells without a slot.', { uses: '1/long rest' }),
    other('On a short rest: recover spell slots totalling up to half your druid level (rounded up), none above level 5.', { name: 'Natural Recovery: spell slots', uses: '1/long rest' })] },
  'land-natures-ward': { text: 'You are immune to the Poisoned condition, and you have Resistance to a damage type associated with your current land choice in the Circle Spells feature, as shown in the Nature\'s Ward table.\n\n- Arid: Fire\n\n- Polar: Cold\n\n- Temperate: Lightning\n\n- Tropical: Poison' },
  'land-natures-sanctuary': { grants: [
    action('Spend a Wild Shape: a 15-ft Cube of spectral trees within 120 ft for 1 minute. You and allies in it have Half Cover, and allies your Nature\'s Ward Resistance.'),
    bonus('Move the Cube up to 60 ft.', { name: 'Nature\'s Sanctuary: move' })] },

  // Fighter
  'fighter-fighting-style': { choice: { kind: 'feat', pick: 1, category: 'fighting-style' } },
  'fighter-second-wind': { grants: [
    bonus('Regain 1d10 + {level:fighter} HP.', { uses: '{counter:second_wind} uses' }),
    pool('Second Wind', '{counter:second_wind}', 'long rest', ONE_BACK)] },
  'fighter-weapon-mastery': { mastery: true, counter: 'weapon_mastery' },
  'fighter-action-surge': { grants: [other('On your turn: take one more action, except the Magic action.', { uses: '{counter:action_surge}/short rest' })] },
  'fighter-tactical-mind': { grants: [other('You fail an ability check: spend a Second Wind to add 1d10 (not spent if you still fail).')] },
  'fighter-extra-attack': twoAttacks,
  'fighter-tactical-shift': { grants: [other('When you use Second Wind as a Bonus Action: move up to half your Speed without provoking Opportunity Attacks.')] },
  'fighter-indomitable': { grants: [other('You fail a save: reroll it with +{level:fighter} and use the new roll.', { uses: '{counter:indomitable}/long rest' })] },
  'fighter-tactical-master': { grants: [other('Attacking with a weapon whose mastery you can use: swap that property for Push, Sap or Slow.')] },
  'fighter-two-extra-attacks': { replaces: ['fighter-extra-attack'], grants: [{ type: 'extraAttack', attacks: 3 }] },
  'fighter-three-extra-attacks': { replaces: ['fighter-two-extra-attacks'], grants: [{ type: 'extraAttack', attacks: 4 }] },
  'champion-remarkable-athlete': { grants: [other('After a Critical Hit: move up to half your Speed without provoking Opportunity Attacks.')] },
  'champion-additional-fighting-style': { choice: { kind: 'feat', pick: 1, category: 'fighting-style' } },
  'champion-superior-critical': { replaces: ['champion-improved-critical'] },
  'champion-heroic-warrior': { grants: [other('In combat, at the start of a turn without Heroic Inspiration: give it to yourself.')] },
  'champion-survivor': { grants: [other('At the start of your turn, Bloodied with at least 1 HP: regain 5 + your CON modifier HP.', { name: 'Heroic Rally' })] },

  // Monk
  'monk-martial-arts': { grants: [bonus('One Unarmed Strike (1d{counter:martial_arts_die} + DEX or STR).', { name: 'Bonus Unarmed Strike' })] },
  'monk-monks-focus': { grants: [
    pool('Focus Points', '{counter:focus_points}', 'short rest', 'Save DC 8 + WIS + your Proficiency Bonus.'),
    bonus('{counter:flurry_strikes} Unarmed Strikes.', { name: 'Flurry of Blows', uses: '1 Focus Point' }),
    bonus('Disengage; for 1 Focus Point, Disengage and Dodge.', { name: 'Patient Defense' }),
    bonus('Dash; for 1 Focus Point, Dash and Disengage, and you jump twice as far this turn.', { name: 'Step of the Wind' })] },
  'monk-uncanny-metabolism': { grants: [other('When you roll Initiative: regain all Focus Points and {level:monk} + 1d{counter:martial_arts_die} HP.', { uses: '1/long rest' })] },
  'monk-deflect-attacks': { grants: [reaction('An attack hits you: reduce its damage by 1d10 + DEX + {level:monk}. Down to 0, spend 1 Focus Point to strike back at a creature (DEX save, two Martial Arts dice + DEX).')] },
  'monk-slow-fall': { grants: [reaction('When you fall: reduce the damage by {level:monk*5}.')] },
  'monk-extra-attack': twoAttacks,
  'monk-stunning-strike': { grants: [other('Once per turn on a hit with a Monk weapon or Unarmed Strike: CON save or Stunned until your next turn. On a success its Speed is halved and the next attack against it has Advantage.', { uses: '1 Focus Point' })] },
  'monk-self-restoration': { grants: [other('At the end of your turn: end Charmed, Frightened or Poisoned on yourself.')] },
  'monk-disciplined-survivor': { grants: [...['str', 'dex', 'con', 'int', 'wis', 'cha'].map(a => prof(`save:${a}`)),
    other('You fail a save: reroll it and use the new roll.', { uses: '1 Focus Point' })] },
  'monk-perfect-focus': { grants: [other('When you roll Initiative without using Uncanny Metabolism, with 3 Focus Points or fewer: you have 4.')] },
  'monk-superior-defense': { grants: [other('At the start of your turn: Resistance to all damage except Force for 1 minute.', { uses: '3 Focus Points' })] },
  'monk-body-and-mind': { grants: [{ type: 'ability', ability: 'dex', amount: 4, max: 25 }, { type: 'ability', ability: 'wis', amount: 4, max: 25 }] },
  'open-hand-technique': { grants: [other('Each Flurry of Blows hit: no Opportunity Attacks until its next turn, or a STR save against being pushed 15 ft, or a DEX save against Prone.')] },
  'open-hand-wholeness-of-body': { grants: [bonus('Regain 1d{counter:martial_arts_die} + your WIS modifier HP.', { uses: '{mod:wis}/long rest' })] },
  'open-hand-fleet-step': { grants: [other('After any other Bonus Action: also use Step of the Wind.')] },
  'open-hand-quivering-palm': { grants: [other('On an Unarmed Strike hit: set up vibrations for {level:monk} days. End them with an action, or in place of one attack: CON save, 10d12 Force damage, half on a success.', { uses: '4 Focus Points' })] },

  // Paladin
  'paladin-lay-on-hands': { grants: [
    bonus('Touch a creature: restore HP from your pool, or spend 5 of it to end Poisoned.'),
    pool('Lay On Hands', '{level:paladin}*5', 'long rest', undefined, { unit: 'hit points' })] },
  'paladin-weapon-mastery': { ...masteryFor('all'), pick: 2 },
  'paladin-fighting-style': { choice: { kind: 'feat', pick: 1, category: 'fighting-style', options: [
    { id: 'paladin-blessed-warrior', name: 'Blessed Warrior', text: 'You learn two Cleric cantrips of your choice (see the Cleric class\'s section for a list of Cleric spells). Guidance and Sacred Flame are recommended. The chosen cantrips count as Paladin spells for you, and Charisma is your spellcasting ability for them. Whenever you gain a Paladin level, you can replace one of these cantrips with another Cleric cantrip.', choice: spellsOf('cleric', 0, 2) }] } },
  'paladin-paladins-smite': { grants: [spell('divine-smite', 'once per long rest without a slot')] },
  'paladin-channel-divinity': { grants: [
    pool('Channel Divinity (Paladin)', '{counter:channel_divinity}', 'long rest', ONE_BACK),
    bonus('For 10 minutes, know where Celestials, Fiends and Undead are within 60 ft, and places and objects consecrated or desecrated.', { name: 'Divine Sense', uses: CD_USE })] },
  'paladin-extra-attack': twoAttacks,
  'paladin-faithful-steed': { grants: [spell('find-steed', 'once per long rest without a slot')] },
  'paladin-aura-of-protection': { grants: [other('You and allies within {counter:aura_range} ft add +{mod:cha} to saving throws (not while you\'re Incapacitated).')] },
  'paladin-abjure-foes': { grants: [action('Up to {mod:cha} creatures within 60 ft: WIS save or Frightened for 1 minute or until damaged, and only a move, an action or a Bonus Action each turn.', { uses: CD_USE })] },
  'paladin-radiant-strikes': { grants: [other('Your Melee weapon and Unarmed Strike hits deal +1d8 Radiant damage.')] },
  'paladin-restoring-touch': { grants: [other('With Lay On Hands: 5 HP of the pool each to end Blinded, Charmed, Deafened, Frightened, Paralyzed or Stunned.')] },
  'devotion-oath-of-devotion-spells': { hidden: true, text: 'The magic of your oath ensures you always have certain spells ready; when you reach a Paladin level specified in the Oath of Devotion Spells table, you thereafter always have the listed spells prepared.' },
  'devotion-sacred-weapon': { grants: [other('With the Attack action: for 10 minutes one Melee weapon adds +{mod:cha} to attack rolls, can deal Radiant damage and sheds light.', { uses: CD_USE })] },
  'devotion-smite-of-protection': { grants: [other('When you cast Divine Smite: you and allies in your aura have Half Cover until your next turn.')] },
  'devotion-holy-nimbus': { grants: [bonus('For 10 minutes: Advantage on saves against Fiends and Undead, enemies starting their turn in your aura take {mod:cha} + {prof} Radiant damage, and it shines as sunlight. A level 5 slot buys it back.', { uses: '1/long rest' })] },

  // Ranger
  'ranger-favored-enemy': { grants: [spell('hunters-mark', 'also without a slot (Favored Enemy)'), pool('Hunter\'s Mark without a slot', '{counter:favored_enemy}', 'long rest')] },
  'ranger-weapon-mastery': { ...masteryFor('all'), pick: 2 },
  'ranger-deft-explorer': { ...expertise(1), name: 'Deft Explorer: Expertise', text: 'Thanks to your travels, you gain the following benefits.\n\nExpertise. Choose one of your skill proficiencies with which you lack Expertise. You gain Expertise in that skill.' },
  'ranger-deft-explorer-languages': { name: 'Deft Explorer: Languages', text: 'You know two languages of your choice from the language tables in "Character Creation."', choice: { kind: 'proficiency', pick: 2, from: [] } },
  'ranger-fighting-style': { choice: { kind: 'feat', pick: 1, category: 'fighting-style', options: [
    { id: 'ranger-druidic-warrior', name: 'Druidic Warrior', text: 'You learn two Druid cantrips of your choice (see the Druid class\'s section for a list of Druid spells). Guidance and Starry Wisp are recommended. The chosen cantrips count as Ranger spells for you, and Wisdom is your spellcasting ability for them. Whenever you gain a Ranger level, you can replace one of these cantrips with another Druid cantrip.', choice: spellsOf('druid', 0, 2) }] } },
  'ranger-extra-attack': twoAttacks,
  'ranger-expertise': expertise(2),
  'ranger-tireless': { grants: [action('Gain 1d8 + your WIS modifier Temporary HP.', { uses: '{mod:wis}/long rest' })] },
  'ranger-natures-veil': { grants: [bonus('You\'re Invisible until the end of your next turn.', { uses: '{mod:wis}/long rest' })] },
  'hunter-hunters-prey': { choice: { kind: 'option', pick: 1, options: [
    { id: 'hunter-colossus-slayer', name: 'Colossus Slayer', text: 'Your tenacity can wear down even the most resilient foes. When you hit a creature with a weapon, the weapon deals an extra 1d8 damage to the target if it\'s missing any of its Hit Points. You can deal this extra damage only once per turn.',
      grants: [other('Once per turn, a weapon hit deals +1d8 damage to a target that\'s missing Hit Points.')] },
    { id: 'hunter-horde-breaker', name: 'Horde Breaker', text: 'Once on each of your turns when you make an attack with a weapon, you can make another attack with the same weapon against a different creature that is within 5 feet of the original target, that is within the weapon\'s range, and that you haven\'t attacked this turn.',
      grants: [other('Once on your turn when you attack with a weapon: attack a different creature within 5 ft of the target with it too.')] }] } },
  'hunter-defensive-tactics': { choice: { kind: 'option', pick: 1, options: [
    { id: 'hunter-escape-the-horde', name: 'Escape the Horde', text: 'Opportunity Attacks have Disadvantage against you.' },
    { id: 'hunter-multiattack-defense', name: 'Multiattack Defense', text: 'When a creature hits you with an attack roll, that creature has Disadvantage on all other attack rolls against you this turn.' }] } },
  'hunter-superior-hunters-prey': { grants: [other('Once per turn, when you damage your Hunter\'s Mark target: deal the mark\'s extra damage to another creature within 30 ft of it.')] },
  'hunter-superior-hunters-defense': { grants: [reaction('When you take damage: Resistance to it, and to that damage type until the end of the turn.')] },

  // Rogue
  'rogue-expertise': { ...expertise(2), text: 'You gain Expertise in two of your skill proficiencies of your choice. Sleight of Hand and Stealth are recommended if you have proficiency in them.' },
  'rogue-expertise-2': { name: 'Expertise', ...expertise(2), text: 'You gain Expertise in two more of your skill proficiencies of your choice.' },
  'rogue-sneak-attack': { grants: [other('Once per turn: +{counter:sneak_attack}d6 damage with a Finesse or Ranged weapon when you have Advantage, or an ally is within 5 ft of the target and you don\'t have Disadvantage.')] },
  'rogue-thieves-cant': { grants: [prof('language:thieves-cant')], choice: { kind: 'proficiency', pick: 1, from: [] } },
  'rogue-weapon-mastery': { ...masteryFor('rogue'), pick: 2 },
  'rogue-cunning-action': { grants: [bonus('Dash, Disengage or Hide.')] },
  'rogue-steady-aim': { grants: [bonus('If you haven\'t moved: Advantage on your next attack this turn, but your Speed is 0 for the rest of it.')] },
  'rogue-cunning-strike': { grants: [other('Give up Sneak Attack dice for an effect: Poison (1d6), Trip (1d6) or Withdraw (1d6). Save DC 8 + DEX + your Proficiency Bonus.')] },
  'rogue-uncanny-dodge': { grants: [reaction('An attacker you can see hits you: halve the damage.')] },
  'rogue-devious-strikes': { grants: [other('More Cunning Strike effects: Daze (2d6), Knock Out (6d6), Obscure (3d6).')] },
  'rogue-slippery-mind': { grants: [prof('save:wis'), prof('save:cha')] },
  'rogue-stroke-of-luck': { grants: [other('You fail a D20 Test: the roll becomes a 20.', { uses: '1/short rest' })] },
  'thief-fast-hands': { grants: [bonus('Sleight of Hand to pick a lock, disarm a trap or pick a pocket; or Utilize; or the Magic action with a magic item.')] },
  'thief-supreme-sneak': { grants: [other('Cunning Strike, Stealth Attack (1d6): the attack doesn\'t end your hiding if you end the turn behind Three-Quarters or Total Cover.', { name: 'Stealth Attack' })] },

  // Sorcerer
  'sorcerer-innate-sorcery': { grants: [bonus('For 1 minute: +1 to your Sorcerer spell save DC, and Advantage on the attack rolls of your Sorcerer spells.', { uses: '2/long rest' })],
    text: t => t.replace('following benefits: - The', 'following benefits:\n\n- The') },
  'sorcerer-font-of-magic': { grants: [
    pool('Sorcery Points', '{counter:sorcery_points}', 'long rest'),
    bonus('Turn Sorcery Points into a spell slot: 2 points for level 1, 3 for level 2, 5 for level 3, 6 for level 4, 7 for level 5. Gone after a long rest.', { name: 'Font of Magic: spell slot' }),
    other('Spend a spell slot for Sorcery Points equal to its level.', { name: 'Font of Magic: Sorcery Points' })],
    text: t => t.slice(0, t.indexOf('Creating Spell Slots Spell Slot Level')).trim() + '\n\n- Level 1 slot: 2 Sorcery Points, from Sorcerer level 2\n\n- Level 2 slot: 3 Sorcery Points, from Sorcerer level 3\n\n- Level 3 slot: 5 Sorcery Points, from Sorcerer level 5\n\n- Level 4 slot: 6 Sorcery Points, from Sorcerer level 7\n\n- Level 5 slot: 7 Sorcery Points, from Sorcerer level 9' },
  'sorcerer-metamagic': { metamagic: true, counter: 'metamagic' },
  'sorcerer-sorcerous-restoration': { grants: [other('On a short rest: regain Sorcery Points, up to half your sorcerer level.', { uses: '1/long rest' })] },
  'sorcerer-sorcery-incarnate': { grants: [other('Out of Innate Sorcery: activate it for 2 Sorcery Points. While it\'s active, use up to two Metamagic options on each spell.')] },
  'sorcerer-arcane-apotheosis': { grants: [other('While Innate Sorcery is active: one Metamagic option each turn costs no Sorcery Points.')] },
  'draconic-sorcery-draconic-resilience': { grants: [{ type: 'hpPerLevel', value: 1, class: true }] },
  'draconic-sorcery-draconic-spells': { hidden: true, text: 'When you reach a Sorcerer level specified in the Draconic Spells table, you thereafter always have the listed spells prepared.' },
  'draconic-sorcery-elemental-affinity': { choice: { kind: 'option', pick: 1, options: ['Acid', 'Cold', 'Fire', 'Lightning', 'Poison'].map(d => ({
    id: `elemental-affinity-${d.toLowerCase()}`, name: d, text: `You have Resistance to ${d} damage, and add your Charisma modifier to one damage roll of a spell that deals it.` })) } },
  'draconic-sorcery-dragon-wings': { grants: [bonus('For 1 hour: a Fly Speed of 60 ft. 3 Sorcery Points buy it back.', { uses: '1/long rest' })] },
  'draconic-sorcery-dragon-companion': { grants: [pool('Summon Dragon without a slot', '1', 'long rest', 'No Material component; you can drop the Concentration for a 1-minute duration.')] },

  // Warlock
  'warlock-eldritch-invocations': { invocations: true, counter: 'invocations' },
  'warlock-magical-cunning': { grants: [other('A 1-minute rite: regain up to half your Pact Magic slots (rounded up).', { uses: '1/long rest' })] },
  'warlock-contact-patron': { grants: [spell('contact-other-plane', 'once per long rest without a slot')] },
  ...Object.fromEntries([6, 7, 8, 9].map(n => [`warlock-mystic-arcanum-${n}`, {
    from: 'warlock-mystic-arcanum', name: `Mystic Arcanum (level ${n} spell)`, choice: spellsOf('warlock', n),
    grants: [pool(`Mystic Arcanum (level ${n} spell)`, '1', 'long rest')],
    text: n === 6
      ? 'Your patron grants you a magical secret called an arcanum. Choose one level 6 Warlock spell as this arcanum.\n\nYou can cast your arcanum spell once without expending a spell slot, and you must finish a Long Rest before you can cast it in this way again.\n\nWhenever you gain a Warlock level, you can replace one of your arcanum spells with another Warlock spell of the same level.'
      : `You gain another arcanum: choose one level ${n} Warlock spell.\n\nYou can cast your arcanum spell once without expending a spell slot, and you must finish a Long Rest before you can cast it in this way again.`,
  }])),
  'warlock-eldritch-master': { grants: [other('Your Magical Cunning regains all your Pact Magic slots.')] },
  'fiend-patron-dark-ones-blessing': { grants: [other('You reduce an enemy to 0 HP, or someone does within 10 ft of you: gain {mod:cha} + {level:warlock} Temporary HP.')] },
  'fiend-patron-fiend-spells': { hidden: true, text: 'The magic of your patron ensures you always have certain spells ready; when you reach a Warlock level specified in the Fiend Spells table, you thereafter always have the listed spells prepared.' },
  'fiend-patron-dark-ones-own-luck': { grants: [other('Add 1d10 to an ability check or save, after seeing the roll.', { uses: '{mod:cha}/long rest' })] },
  'fiend-patron-fiendish-resilience': { grants: [other('After a short or long rest: choose a damage type other than Force to have Resistance to.')] },
  'fiend-patron-hurl-through-hell': { grants: [other('Once per turn when you hit: CHA save, or the target vanishes until the end of your next turn, Incapacitated, taking 8d10 Psychic damage if it isn\'t a Fiend. A Pact Magic slot buys it back.', { uses: '1/long rest' })] },

  // Wizard
  'wizard-spellcasting': { text: t => t.replace('another Wizard cantrip of your choice.\n\nanother Wizard cantrip', 'another Wizard cantrip of your choice.\n\nWhen you reach Wizard levels 4 and 10, you learn another Wizard cantrip') },
  'wizard-ritual-adept': { grants: [other('Cast any spell with the Ritual tag in your spellbook as a Ritual, reading from the book; it doesn\'t have to be prepared.')] },
  'wizard-arcane-recovery': { grants: [
    other('On a short rest: recover spell slots totalling up to {counter:arcane_recovery} levels, none above level 5.', { uses: '1/long rest' })] },
  'wizard-scholar': expertise(1, ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion']),
  'wizard-memorize-spell': { grants: [other('On a short rest: swap one prepared spell for another from your spellbook.')] },
  'wizard-spell-mastery-1': { from: 'wizard-spell-mastery', name: 'Spell Mastery: level 1 spell', choice: { kind: 'spell', pick: 1, filter: { mine: true, level: 1, action: true }, prepares: true },
    grants: [other('Cast your chosen level 1 and level 2 spells at their lowest level at will.', { name: 'Spell Mastery' })] },
  'wizard-spell-mastery-2': { from: 'wizard-spell-mastery', name: 'Spell Mastery: level 2 spell', choice: { kind: 'spell', pick: 1, filter: { mine: true, level: 2, action: true }, prepares: true } },
  'wizard-signature-spells': { choice: { kind: 'spell', pick: 2, filter: { mine: true, level: 3 }, prepares: true },
    grants: [pool('Signature Spells', '2', 'short rest', 'Each of the two once, at level 3, without a slot.')] },
  'evoker-evocation-savant': { choice: { kind: 'spell', pick: 2, filter: { class: 'wizard', levels: [1, 2], school: ['Evocation'] }, toBook: true } },
  ...Object.fromEntries([5, 7, 9, 11, 13, 15, 17].map(n => [`evoker-evocation-savant-${n}`, {
    from: 'evoker-evocation-savant', name: 'Evocation Savant: another spell',
    text: 'Whenever you gain access to a new level of spell slots in this class, you can add one Wizard spell from the Evocation school to your spellbook for free. The chosen spell must be of a level for which you have spell slots.',
    choice: { kind: 'spell', pick: 1, filter: { class: 'wizard', levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], castable: true, school: ['Evocation'] }, toBook: true },
  }])),
  'evoker-overchannel': { grants: [other('A Wizard spell cast with a slot of levels 1–5 deals maximum damage this turn. After the first time each long rest, you take 2d12 Necrotic damage per slot level, 1d12 more each time.')] },
}

// Subclass features by level; the source's own order otherwise.
export const SUBCLASS_EXTRA = { evoker: { 5: ['evoker-evocation-savant-5'], 7: ['evoker-evocation-savant-7'], 9: ['evoker-evocation-savant-9'], 11: ['evoker-evocation-savant-11'], 13: ['evoker-evocation-savant-13'], 15: ['evoker-evocation-savant-15'], 17: ['evoker-evocation-savant-17'] } }

// Spells a subclass always has prepared, from the PDF's tables.
export const SUBCLASS_SPELLS = {
  'life-domain': { 3: 'aid bless cure-wounds lesser-restoration', 5: 'mass-healing-word revivify', 7: 'aura-of-life death-ward', 9: 'greater-restoration mass-cure-wounds' },
  'oath-of-devotion': { 3: 'protection-from-evil-and-good shield-of-faith', 5: 'aid zone-of-truth', 9: 'beacon-of-hope dispel-magic', 13: 'freedom-of-movement guardian-of-faith', 17: 'commune flame-strike' },
  'draconic-sorcery': { 3: 'alter-self chromatic-orb command dragons-breath', 5: 'fear fly', 7: 'arcane-eye charm-monster', 9: 'legend-lore summon-dragon' },
  'fiend-patron': { 3: 'burning-hands command scorching-ray suggestion', 5: 'fireball stinking-cloud', 7: 'fire-shield wall-of-fire', 9: 'geas insect-plague' },
}
export const LAND_SPELLS = {
  arid: { 3: 'blur burning-hands fire-bolt', 5: 'fireball', 7: 'blight', 9: 'wall-of-stone' },
  polar: { 3: 'fog-cloud hold-person ray-of-frost', 5: 'sleet-storm', 7: 'ice-storm', 9: 'cone-of-cold' },
  temperate: { 3: 'misty-step shocking-grasp sleep', 5: 'lightning-bolt', 7: 'freedom-of-movement', 9: 'tree-stride' },
  tropical: { 3: 'acid-splash ray-of-sickness web', 5: 'stinking-cloud', 7: 'polymorph', 9: 'insect-plague' },
}

// ── Metamagic and invocations ────────────────────────────────────────────────
// Their text comes from the PDF's text (see the importer); this is what they do.

const atWill = (id, note = 'at will') => [spell(id, note)]
const cantripPick = (group, filter) => ({ kind: 'spell', pick: 1, group, filter: { mine: true, level: 0, damage: true, ...filter } })

export const INVOCATIONS = {
  'agonizing-blast': { level: 2, cantrip: true, again: 2, choice: cantripPick('agonizing-blast') },
  'armor-of-shadows': { grants: atWill('mage-armor', 'at will, on yourself') },
  'ascendant-step': { level: 5, grants: atWill('levitate', 'at will, on yourself') },
  'devils-sight': { level: 2 },
  'devouring-blade': { level: 12, needs: 'thirsting-blade', grants: [other('With the Attack action: attack three times with your pact weapon.')] },
  'eldritch-mind': {},
  'eldritch-smite': { level: 5, needs: 'pact-of-the-blade', grants: [other('Once per turn on a pact weapon hit: spend a Pact Magic slot for +1d8 Force damage and 1d8 per slot level, and knock a Huge or smaller target Prone.')] },
  'eldritch-spear': { level: 2, cantrip: true, again: 2, choice: cantripPick('eldritch-spear', { reach: true }) },
  'fiendish-vigor': { level: 2, grants: atWill('false-life', 'at will, on yourself, with the highest roll') },
  'gaze-of-two-minds': { level: 5, grants: [bonus('Touch a willing creature and perceive through its senses until the end of your next turn; a Bonus Action each turn keeps it going.')] },
  'gift-of-the-depths': { level: 5, grants: [spell('water-breathing', 'once per long rest without a slot')] },
  'gift-of-the-protectors': { level: 9, needs: 'pact-of-the-tome' },
  'investment-of-the-chain-master': { level: 5, needs: 'pact-of-the-chain', grants: [
    bonus('Your familiar takes the Attack action.', { name: 'Chain Master: familiar attacks' }),
    reaction('Your familiar takes damage: it has Resistance to it.', { name: 'Chain Master: protect familiar' })] },
  'lessons-of-the-first-ones': { level: 2, again: 3, choice: { kind: 'feat', pick: 1, category: 'origin' } },
  'lifedrinker': { level: 9, needs: 'pact-of-the-blade', grants: [other('Once per turn on a pact weapon hit: +1d6 Necrotic, Psychic or Radiant damage, and you may spend a Hit Die to regain it + your CON modifier HP.')] },
  'mask-of-many-faces': { level: 2, grants: atWill('disguise-self') },
  'master-of-myriad-forms': { level: 5, grants: atWill('alter-self') },
  'misty-visions': { level: 2, grants: atWill('silent-image') },
  // Only on yourself and only in the dark, so a warlock may still prepare it.
  'one-with-shadows': { level: 5, grants: [action('On yourself, while you\'re in Dim Light or Darkness.', { name: 'Invisibility (One with Shadows)', uses: 'at will' })] },
  'otherworldly-leap': { level: 2, grants: atWill('jump', 'at will, on yourself') },
  'pact-of-the-blade': { grants: [bonus('Conjure a pact weapon, or bond with a magic weapon you touch. Attack with Charisma, dealing its damage type or Necrotic, Psychic or Radiant.')] },
  'pact-of-the-chain': { grants: [spell('find-familiar', 'as a Magic action, without a slot'),
    other('With the Attack action: give up one attack to let your familiar attack with its Reaction.', { name: 'Pact familiar' })] },
  'pact-of-the-tome': { choices: [
    { id: 'cantrips', name: 'Cantrips', kind: 'spell', pick: 3, filter: { level: 0 } },
    { id: 'rituals', name: 'Rituals', kind: 'spell', pick: 2, filter: { level: 1, ritual: true } }] },
  'repelling-blast': { level: 2, cantrip: true, again: 2, choice: cantripPick('repelling-blast', { attack: true }) },
  'thirsting-blade': { level: 5, needs: 'pact-of-the-blade', grants: [other('With the Attack action: attack twice with your pact weapon.')] },
  'visions-of-distant-realms': { level: 9, grants: atWill('arcane-eye') },
  'whispers-of-the-grave': { level: 7, grants: atWill('speak-with-dead') },
  'witch-sight': { level: 15 },
}

// ── Feats ────────────────────────────────────────────────────────────────────

const ANY = ['str', 'dex', 'con', 'int', 'wis', 'cha']
const ABILITY = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }
// The ability a trait's or feat's spells are cast with.
export const castingChoice = prefix => ({
  kind: 'option', pick: 1,
  options: ['int', 'wis', 'cha'].map(a => ({ id: `${prefix}-${a}`, name: ABILITY[a], text: `${ABILITY[a]} is your spellcasting ability for these spells.`, grants: [{ type: 'castingAbility', ability: a }] })),
})
const boon = (from = ANY) => ({ category: 'epic-boon', prereq: { level: 19 }, choice: { kind: 'abilityBonus', pick: 1, amount: 1, max: 30, from } })
const style = { category: 'fighting-style', prereq: { feature: 'Fighting Style' } }

export const FEATS = {
  'alert': { category: 'origin', grants: [other('When you roll Initiative: add +{prof}, then you may swap your place with a willing ally.')] },
  'magic-initiate': { category: 'origin', repeatable: true, choice: { kind: 'option', pick: 1, options: ['cleric', 'druid', 'wizard'].map(c => {
    const Name = c[0].toUpperCase() + c.slice(1)
    return {
      id: `magic-initiate-${c}`, name: Name, spellsAs: `Magic Initiate (${Name})`,
      text: `You learn two cantrips and a level 1 spell from the ${Name} spell list. You always have that spell prepared. You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest. You can also cast the spell using any spell slots you have.`,
      choices: [
        { id: 'ability', name: 'Spellcasting ability', ...castingChoice(`magic-initiate-${c}`) },
        { id: 'cantrips', name: 'Cantrips', ...spellsOf(c, 0, 2) },
        { id: 'spell', name: 'Level 1 spell', ...spellsOf(c, 1) },
      ],
    }
  }) } },
  'savage-attacker': { category: 'origin', grants: [other('Once per turn on a weapon hit: roll the damage dice twice and use either.')] },
  'skilled': { category: 'origin', repeatable: true, choice: { kind: 'proficiency', pick: 3, from: 'skills and tools' } },
  'grappler': { category: 'general', prereq: { level: 4, anyAbilities: { str: 13, dex: 13 } }, choice: { kind: 'abilityBonus', pick: 1, amount: 1, from: ['str', 'dex'] },
    grants: [other('Once per turn, an Unarmed Strike hit in the Attack action can deal damage and grapple.', { name: 'Punch and Grab' })] },
  'archery': style, 'defense': style, 'great-weapon-fighting': style, 'two-weapon-fighting': { ...style, name: 'Two-Weapon Fighting' },
  'boon-of-combat-prowess': { ...boon(), grants: [other('You miss with an attack roll: hit instead. Again from the start of your next turn.')] },
  'boon-of-dimensional-travel': { ...boon(), grants: [other('Right after the Attack or Magic action: teleport up to 30 ft.')] },
  'boon-of-fate': { ...boon(), grants: [other('You or a creature within 60 ft succeeds or fails a D20 Test: add or subtract 2d4. Again after a rest or when you roll Initiative.')] },
  'boon-of-irresistible-offense': { ...boon(['str', 'dex']), grants: [other('On a natural 20 to attack: extra damage equal to the ability score this boon raised.')] },
  'boon-of-spell-recall': { ...boon(['int', 'wis', 'cha']), prereq: { level: 19, feature: 'Spellcasting' }, grants: [other('Casting with a level 1–4 slot: roll 1d4; on the slot\'s own level it isn\'t spent.')] },
  'boon-of-the-night-spirit': { ...boon(), grants: [bonus('In Dim Light or Darkness: you\'re Invisible until you take an action, Bonus Action or Reaction.')] },
  'boon-of-truesight': boon(),
}

// ── Backgrounds ──────────────────────────────────────────────────────────────

export const BACKGROUNDS = {
  acolyte: { name: 'Acolyte', abilities: ['int', 'wis', 'cha'], feat: { id: 'magic-initiate', option: 'magic-initiate-cleric' }, skills: ['insight', 'religion'], tool: 'tool:calligraphers-supplies',
    equipment: 'Choose A or B: (A) Calligrapher\'s Supplies, Book (prayers), Holy Symbol, Parchment (10 sheets), Robe, 8 GP; or (B) 50 GP' },
  criminal: { name: 'Criminal', abilities: ['dex', 'con', 'int'], feat: { id: 'alert' }, skills: ['sleight-of-hand', 'stealth'], tool: 'tool:thieves-tools',
    equipment: 'Choose A or B: (A) 2 Daggers, Thieves\' Tools, Crowbar, 2 Pouches, Traveler\'s Clothes, 16 GP; or (B) 50 GP' },
  sage: { name: 'Sage', abilities: ['con', 'int', 'wis'], feat: { id: 'magic-initiate', option: 'magic-initiate-wizard' }, skills: ['arcana', 'history'], tool: 'tool:calligraphers-supplies',
    equipment: 'Choose A or B: (A) Quarterstaff, Calligrapher\'s Supplies, Book (history), Parchment (8 sheets), Robe, 8 GP; or (B) 50 GP' },
  soldier: { name: 'Soldier', abilities: ['str', 'dex', 'con'], feat: { id: 'savage-attacker' }, skills: ['athletics', 'intimidation'], toolChoice: ['Gaming set', GAMING],
    equipment: 'Choose A or B: (A) Spear, Shortbow, 20 Arrows, Gaming Set (same as above), Healer\'s Kit, Quiver, Traveler\'s Clothes, 14 GP; or (B) 50 GP' },
}

// ── Species ──────────────────────────────────────────────────────────────────
// Text as the PDF prints it, trait by trait.

const DARKVISION = feet => ({ id: 'darkvision', name: 'Darkvision', text: `You have Darkvision with a range of ${feet} feet.` })
const SIZE = (medium, small) => ({ id: 'size', name: 'Size', text: `Medium (about ${medium}) or Small (about ${small}), chosen when you select this species.`,
  choice: { kind: 'option', pick: 1, options: [{ id: 'medium', name: 'Medium', text: `About ${medium}.` }, { id: 'small', name: 'Small', text: `About ${small}.` }] } })
const LINEAGE_SPELL = 'Always prepared. You can cast it once per long rest without a spell slot, or with any slots you have of the right level.'
const later = (three, five) => [spell(three, LINEAGE_SPELL, { minLevel: 3 }), spell(five, LINEAGE_SPELL, { minLevel: 5 })]
const ABILITY_NOTE = 'Intelligence, Wisdom, or Charisma is your spellcasting ability for the spells you cast with this trait'

const DRAGONS = { Black: 'Acid', Blue: 'Lightning', Brass: 'Fire', Bronze: 'Lightning', Copper: 'Acid', Gold: 'Fire', Green: 'Poison', Red: 'Fire', Silver: 'Cold', White: 'Cold' }

export const SPECIES = {
  dragonborn: { name: 'Dragonborn', size: 'Medium', height: 'about 5–7 feet tall', speed: 30, traits: [
    { id: 'draconic-ancestry', name: 'Draconic Ancestry', text: 'Your lineage stems from a dragon progenitor. Choose the kind of dragon from the Draconic Ancestors table. Your choice affects your Breath Weapon and Damage Resistance traits as well as your appearance.',
      choice: { kind: 'option', pick: 1, options: Object.entries(DRAGONS).map(([d, t]) => ({ id: d.toLowerCase(), name: `${d} (${t})`, text: `${t} damage, for your Breath Weapon and your Resistance.` })) } },
    { id: 'breath-weapon', name: 'Breath Weapon', text: 'When you take the Attack action on your turn, you can replace one of your attacks with an exhalation of magical energy in either a 15-foot Cone or a 30-foot Line that is 5 feet wide (choose the shape each time). Each creature in that area must make a Dexterity saving throw (DC 8 plus your Constitution modifier and Proficiency Bonus). On a failed save, a creature takes 1d10 damage of the type determined by your Draconic Ancestry trait. On a successful save, a creature takes half as much damage. This damage increases by 1d10 when you reach character levels 5 (2d10), 11 (3d10), and 17 (4d10).\n\nYou can use this Breath Weapon a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.',
      grants: [other('In place of one attack: a 15-ft Cone or 30-ft Line, DEX save (DC 8 + CON + your Proficiency Bonus), {tier}d10 damage of your ancestry\'s type, half on a success.', { uses: '{prof}/long rest' })] },
    { id: 'damage-resistance', name: 'Damage Resistance', text: 'You have Resistance to the damage type determined by your Draconic Ancestry trait.' },
    DARKVISION(60),
    { id: 'draconic-flight', name: 'Draconic Flight', text: 'When you reach character level 5, you can channel draconic magic to give yourself temporary flight. As a Bonus Action, you sprout spectral wings on your back that last for 10 minutes or until you retract the wings (no action required) or have the Incapacitated condition. During that time, you have a Fly Speed equal to your Speed. Your wings appear to be made of the same energy as your Breath Weapon. Once you use this trait, you can’t use it again until you finish a Long Rest.',
      grants: [bonus('Spectral wings for 10 minutes: a Fly Speed equal to your Speed.', { uses: '1/long rest', minLevel: 5 })] },
  ] },
  dwarf: { name: 'Dwarf', size: 'Medium', height: 'about 4–5 feet tall', speed: 30, traits: [
    DARKVISION(120),
    { id: 'dwarven-resilience', name: 'Dwarven Resilience', text: 'You have Resistance to Poison damage. You also have Advantage on saving throws you make to avoid or end the Poisoned condition.' },
    { id: 'dwarven-toughness', name: 'Dwarven Toughness', text: 'Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.', grants: [{ type: 'hpPerLevel', value: 1 }] },
    { id: 'stonecunning', name: 'Stonecunning', text: 'As a Bonus Action, you gain Tremorsense with a range of 60 feet for 10 minutes. You must be on a stone surface or touching a stone surface to use this Tremorsense. The stone can be natural or worked.\n\nYou can use this Bonus Action a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.',
      grants: [bonus('On or touching stone: Tremorsense 60 ft for 10 minutes.', { uses: '{prof}/long rest' })] },
  ] },
  elf: { name: 'Elf', size: 'Medium', height: 'about 5–6 feet tall', speed: 30, traits: [
    DARKVISION(60),
    { id: 'elven-lineage', name: 'Elven Lineage', text: `You are part of a lineage that grants you supernatural abilities. Choose a lineage from the Elven Lineages table. You gain the level 1 benefit of that lineage.\n\nWhen you reach character levels 3 and 5, you learn a higher-level spell, as shown on the table. You always have that spell prepared. You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest. You can also cast the spell using any spell slots you have of the appropriate level.\n\n${ABILITY_NOTE} (choose the ability when you select the lineage).`,
      choice: { kind: 'option', pick: 1, options: [
        { id: 'drow', name: 'Drow', text: 'The range of your Darkvision increases to 120 feet. You also know the Dancing Lights cantrip. At character level 3 you learn Faerie Fire, and at level 5 Darkness.',
          grants: [spell('dancing-lights'), ...later('faerie-fire', 'darkness')], choice: castingChoice('drow') },
        { id: 'high-elf', name: 'High Elf', text: 'You know the Prestidigitation cantrip. Whenever you finish a Long Rest, you can replace that cantrip with a different cantrip from the Wizard spell list. At character level 3 you learn Detect Magic, and at level 5 Misty Step.',
          grants: later('detect-magic', 'misty-step'), spellsAs: 'High Elf',
          choices: [{ id: 'ability', name: 'Spellcasting ability', ...castingChoice('high-elf') }, { id: 'cantrip', name: 'Cantrip (Prestidigitation, until you swap it on a long rest)', ...spellsOf('wizard', 0) }] },
        { id: 'wood-elf', name: 'Wood Elf', text: 'Your Speed increases to 35 feet. You also know the Druidcraft cantrip. At character level 3 you learn Longstrider, and at level 5 Pass without Trace.',
          grants: [{ type: 'speed', value: 5 }, spell('druidcraft'), ...later('longstrider', 'pass-without-trace')], choice: castingChoice('wood-elf') },
      ] } },
    { id: 'fey-ancestry', name: 'Fey Ancestry', text: 'You have Advantage on saving throws you make to avoid or end the Charmed condition.' },
    { id: 'keen-senses', name: 'Keen Senses', text: 'You have proficiency in the Insight, Perception, or Survival skill.', choice: { kind: 'skill', pick: 1, from: ['insight', 'perception', 'survival'] } },
    { id: 'trance', name: 'Trance', text: 'You don’t need to sleep, and magic can’t put you to sleep. You can finish a Long Rest in 4 hours if you spend those hours in a trancelike meditation, during which you retain consciousness.' },
  ] },
  gnome: { name: 'Gnome', size: 'Small', height: 'about 3–4 feet tall', speed: 30, traits: [
    DARKVISION(60),
    { id: 'gnomish-cunning', name: 'Gnomish Cunning', text: 'You have Advantage on Intelligence, Wisdom, and Charisma saving throws.' },
    { id: 'gnomish-lineage', name: 'Gnomish Lineage', text: `You are part of a lineage that grants you supernatural abilities. Choose one of the following options; whichever one you choose, ${ABILITY_NOTE} (choose the ability when you select the lineage).`,
      choice: { kind: 'option', pick: 1, options: [
        { id: 'forest-gnome', name: 'Forest Gnome', text: 'You know the Minor Illusion cantrip. You also always have the Speak with Animals spell prepared. You can cast it without a spell slot a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest. You can also use any spell slots you have to cast the spell.',
          grants: [spell('minor-illusion'), spell('speak-with-animals', 'also without a slot (see your uses)'), pool('Speak with Animals without a slot', '{prof}', 'long rest')], choice: castingChoice('forest-gnome') },
        { id: 'rock-gnome', name: 'Rock Gnome', text: 'You know the Mending and Prestidigitation cantrips. In addition, you can spend 10 minutes casting Prestidigitation to create a Tiny clockwork device (AC 5, 1 HP), such as a toy, fire starter, or music box. When you create the device, you determine its function by choosing one effect from Prestidigitation; the device produces that effect whenever you or another creature takes a Bonus Action to activate it with a touch. If the chosen effect has options within it, you choose one of those options for the device when you create it. For example, if you choose the spell’s ignite-extinguish effect, you determine whether the device ignites or extinguishes fire; the device doesn’t do both. You can have three such devices in existence at a time, and each falls apart 8 hours after its creation or when you dismantle it with a touch as a Utilize action.',
          grants: [spell('mending'), spell('prestidigitation')], choice: castingChoice('rock-gnome') },
      ] } },
  ] },
  goliath: { name: 'Goliath', size: 'Medium', height: 'about 7–8 feet tall', speed: 35, traits: [
    { id: 'giant-ancestry', name: 'Giant Ancestry', text: 'You are descended from Giants. Choose one of the following benefits—a supernatural boon from your ancestry; you can use the chosen benefit a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.',
      choice: { kind: 'option', pick: 1, options: [
        { id: 'clouds-jaunt', name: 'Cloud’s Jaunt (Cloud Giant)', text: 'As a Bonus Action, you magically teleport up to 30 feet to an unoccupied space you can see.', grants: [bonus('Teleport up to 30 ft to a space you can see.', { uses: '{prof}/long rest' })] },
        { id: 'fires-burn', name: 'Fire’s Burn (Fire Giant)', text: 'When you hit a target with an attack roll and deal damage to it, you can also deal 1d10 Fire damage to that target.', grants: [other('On a hit that deals damage: +1d10 Fire damage.', { uses: '{prof}/long rest' })] },
        { id: 'frosts-chill', name: 'Frost’s Chill (Frost Giant)', text: 'When you hit a target with an attack roll and deal damage to it, you can also deal 1d6 Cold damage to that target and reduce its Speed by 10 feet until the start of your next turn.', grants: [other('On a hit that deals damage: +1d6 Cold damage and −10 ft Speed until your next turn.', { uses: '{prof}/long rest' })] },
        { id: 'hills-tumble', name: 'Hill’s Tumble (Hill Giant)', text: 'When you hit a Large or smaller creature with an attack roll and deal damage to it, you can give that target the Prone condition.', grants: [other('On a hit that damages a Large or smaller creature: it\'s Prone.', { uses: '{prof}/long rest' })] },
        { id: 'stones-endurance', name: 'Stone’s Endurance (Stone Giant)', text: 'When you take damage, you can take a Reaction to roll 1d12. Add your Constitution modifier to the number rolled and reduce the damage by that total.', grants: [reaction('When you take damage: reduce it by 1d12 + your CON modifier.', { uses: '{prof}/long rest' })] },
        { id: 'storms-thunder', name: 'Storm’s Thunder (Storm Giant)', text: 'When you take damage from a creature within 60 feet of you, you can take a Reaction to deal 1d8 Thunder damage to that creature.', grants: [reaction('A creature within 60 ft damages you: it takes 1d8 Thunder damage.', { uses: '{prof}/long rest' })] },
      ] } },
    { id: 'large-form', name: 'Large Form', text: 'Starting at character level 5, you can change your size to Large as a Bonus Action if you’re in a big enough space. This transformation lasts for 10 minutes or until you end it (no action required). For that duration, you have Advantage on Strength checks, and your Speed increases by 10 feet. Once you use this trait, you can’t use it again until you finish a Long Rest.',
      grants: [bonus('Become Large for 10 minutes: Advantage on Strength checks and +10 ft Speed.', { uses: '1/long rest', minLevel: 5 })] },
    { id: 'powerful-build', name: 'Powerful Build', text: 'You have Advantage on any ability check you make to end the Grappled condition. You also count as one size larger when determining your carrying capacity.' },
  ] },
  halfling: { name: 'Halfling', size: 'Small', height: 'about 2–3 feet tall', speed: 30, traits: [
    { id: 'brave', name: 'Brave', text: 'You have Advantage on saving throws you make to avoid or end the Frightened condition.' },
    { id: 'halfling-nimbleness', name: 'Halfling Nimbleness', text: 'You can move through the space of any creature that is a size larger than you, but you can’t stop in the same space.' },
    { id: 'luck', name: 'Luck', text: 'When you roll a 1 on the d20 of a D20 Test, you can reroll the die, and you must use the new roll.', grants: [other('Reroll a 1 on the d20 of any D20 Test, and use the new roll.')] },
    { id: 'naturally-stealthy', name: 'Naturally Stealthy', text: 'You can take the Hide action even when you are obscured only by a creature that is at least one size larger than you.' },
  ] },
  human: { name: 'Human', speed: 30, traits: [
    SIZE('4–7 feet tall', '2–4 feet tall'),
    { id: 'resourceful', name: 'Resourceful', text: 'You gain Heroic Inspiration whenever you finish a Long Rest.' },
    { id: 'skillful', name: 'Skillful', text: 'You gain proficiency in one skill of your choice.', choice: { kind: 'skill', pick: 1, from: [] } },
    { id: 'versatile', name: 'Versatile', text: 'You gain an Origin feat of your choice (see “Feats”). Skilled is recommended.', choice: { kind: 'feat', pick: 1, category: 'origin' } },
  ] },
  orc: { name: 'Orc', size: 'Medium', height: 'about 6–7 feet tall', speed: 30, traits: [
    { id: 'adrenaline-rush', name: 'Adrenaline Rush', text: 'You can take the Dash action as a Bonus Action. When you do so, you gain a number of Temporary Hit Points equal to your Proficiency Bonus.\n\nYou can use this trait a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Short or Long Rest.',
      grants: [bonus('Dash, and gain {prof} Temporary HP.', { uses: '{prof}/short rest' })] },
    DARKVISION(120),
    { id: 'relentless-endurance', name: 'Relentless Endurance', text: 'When you are reduced to 0 Hit Points but not killed outright, you can drop to 1 Hit Point instead. Once you use this trait, you can’t do so again until you finish a Long Rest.',
      grants: [other('Reduced to 0 HP but not killed: drop to 1 HP instead.', { uses: '1/long rest' })] },
  ] },
  tiefling: { name: 'Tiefling', speed: 30, traits: [
    SIZE('4–7 feet tall', '3–4 feet tall'),
    DARKVISION(60),
    { id: 'fiendish-legacy', name: 'Fiendish Legacy', text: `You are the recipient of a legacy that grants you supernatural abilities. Choose a legacy from the Fiendish Legacies table. You gain the level 1 benefit of the chosen legacy.\n\nWhen you reach character levels 3 and 5, you learn a higher-level spell, as shown on the table. You always have that spell prepared. You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest. You can also cast the spell using any spell slots you have of the appropriate level.\n\n${ABILITY_NOTE} (choose the ability when you select the legacy).`,
      choice: { kind: 'option', pick: 1, options: [
        { id: 'abyssal', name: 'Abyssal', text: 'You have Resistance to Poison damage. You also know the Poison Spray cantrip. At character level 3 you learn Ray of Sickness, and at level 5 Hold Person.', grants: [spell('poison-spray'), ...later('ray-of-sickness', 'hold-person')], choice: castingChoice('abyssal') },
        { id: 'chthonic', name: 'Chthonic', text: 'You have Resistance to Necrotic damage. You also know the Chill Touch cantrip. At character level 3 you learn False Life, and at level 5 Ray of Enfeeblement.', grants: [spell('chill-touch'), ...later('false-life', 'ray-of-enfeeblement')], choice: castingChoice('chthonic') },
        { id: 'infernal', name: 'Infernal', text: 'You have Resistance to Fire damage. You also know the Fire Bolt cantrip. At character level 3 you learn Hellish Rebuke, and at level 5 Darkness.', grants: [spell('fire-bolt'), ...later('hellish-rebuke', 'darkness')], choice: castingChoice('infernal') },
      ] } },
    { id: 'otherworldly-presence', name: 'Otherworldly Presence', text: 'You know the Thaumaturgy cantrip. When you cast it with this trait, the spell uses the same spellcasting ability you use for your Fiendish Legacy trait.', grants: [spell('thaumaturgy')] },
  ] },
}
