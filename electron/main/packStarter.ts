// path: electron/main/packStarter.ts
// The file "New pack" writes (Game Rules → Rule packs; electron/main/ipc/rules.ts):
// a pack with no live entries and, in every list, one commented-out example of
// that kind of entry. The examples are real objects laid out as JSON, so each
// is valid JSON the moment the DM uncomments it. Packs may hold comments
// (electron/main/jsonc.ts). If the pack format changes, check that the
// uncommented examples still load without problems.

// JSON laid out for reading: short arrays and objects stay on one line.
function readableJson(v: unknown, indent = ''): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  const inner = indent + '  '
  const isArr = Array.isArray(v)
  const items = isArr
    ? (v as unknown[]).map(x => readableJson(x, inner))
    : Object.entries(v as Record<string, unknown>).map(([k, x]) => `${JSON.stringify(k)}: ${readableJson(x, inner)}`)
  if (!items.length) return isArr ? '[]' : '{}'
  const oneLine = isArr ? `[${items.join(', ')}]` : `{ ${items.join(', ')} }`
  if (!oneLine.includes('\n') && indent.length + oneLine.length <= 92) return oneLine
  return `${isArr ? '[' : '{'}\n${items.map(i => inner + i).join(',\n')}\n${indent}${isArr ? ']' : '}'}`
}

const comment = (lines: string[]) => lines.map(l => `    // ${l}`)
const commentedOut = (entry: object) => readableJson(entry).split('\n').map(l => `    // ${l}`)

export function starterPackText(id: string, name: string, book: string): string {
  const x = (local: string) => `${id}:${local}`
  const src = { source: book }

  const klass = {
    id: x('warden'), name: 'Warden', ...src,
    hitDie: 10, subclassLevel: 3, subclassTitle: 'Warden Oath',
    savingThrows: ['str', 'wis'],
    proficiencies: ['armor:light', 'armor:medium', 'armor:shields', 'weapon:simple', 'weapon:martial'],
    skillChoice: { pick: 2, from: ['athletics', 'insight', 'nature', 'perception', 'survival'] },
    multiclass: { prereq: { all: { str: 13, wis: 13 } }, proficiencies: ['armor:light', 'armor:shields', 'weapon:simple'] },
    levels: { 1: [x('watchful-eye')], 2: [x('stand-fast')] },
    features: {
      [x('watchful-eye')]: { id: x('watchful-eye'), name: 'Watchful Eye', desc: 'You can’t be surprised while you are conscious.' },
      [x('stand-fast')]: {
        id: x('stand-fast'), name: 'Stand Fast',
        desc: 'As a bonus action, you plant your feet: until the start of your next turn, you can’t be moved against your will and you have advantage on Strength saving throws.',
        grants: [{ type: 'action', economy: 'bonus', uses: '{mod:wis}/long rest' }],
      },
    },
  }

  const subclass = {
    id: x('oath-of-the-hearth'), name: 'Oath of the Hearth', ...src,
    class: 'dnd2014:paladin',
    levels: { 3: [x('hearthward')], 7: [x('aura-of-welcome')] },
    features: {
      [x('hearthward')]: {
        id: x('hearthward'), name: 'Hearthward',
        desc: 'As a bonus action, choose a creature you can see within 30 feet. Until the start of your next turn, it has a +2 bonus to AC.',
        grants: [{ type: 'action', economy: 'bonus', uses: '1/short rest' }],
      },
      [x('aura-of-welcome')]: {
        id: x('aura-of-welcome'), name: 'Aura of Welcome',
        desc: 'You and friendly creatures within 10 feet of you can’t be frightened while you are conscious.',
      },
    },
    spells: [
      { classLevel: 3, spell: 'dnd2014:sanctuary', mode: 'always' },
      { classLevel: 3, spell: 'dnd2014:shield-of-faith', mode: 'always' },
    ],
  }

  const species = {
    id: x('mossling'), name: 'Mossling', ...src,
    size: 'Small', speed: 25,
    abilityBonuses: { wis: 2, con: 1 },
    languages: ['language:common', 'language:sylvan'],
    features: [
      { id: x('mossling-darkvision'), name: 'Darkvision', desc: 'You can see in dim light within 60 feet of you as if it were bright light, and in darkness as if it were dim light.' },
      { id: x('root-step'), name: 'Root Step', desc: 'Difficult terrain made of plants or roots doesn’t cost you extra movement.' },
    ],
    desc: 'Small, patient folk who grow their homes from living wood.',
  }

  const background = {
    id: x('lamplighter'), name: 'Lamplighter', ...src,
    proficiencies: ['skill:perception', 'skill:stealth', 'tool:thieves-tools'],
    feature: { name: 'Night Rounds', desc: 'You know the streets of your home city after dark: which lanes are safe, who keeps late hours, and where the watch walks.' },
    choices: [{ id: x('lamplighter-language'), name: 'Language', kind: 'proficiency', pick: 1, from: [] }],
    desc: 'You walked the city each dusk, lighting its lamps and watching its shadows.',
  }

  const feat = {
    id: x('lucky-break'), name: 'Lucky Break', ...src,
    prereq: { abilities: { cha: 13 } },
    summary: 'Reroll a d20 once per long rest.',
    desc: 'Once per long rest, when you roll a d20 for an attack roll, ability check or saving throw, you can roll it again. You must use the new roll.',
    grants: [{ type: 'action', economy: 'other', uses: '1/long rest' }],
  }

  const spell = {
    id: x('ember-lance'), name: 'Ember Lance', ...src,
    level: 1, school: 'Evocation', castingTime: '1 action', range: '60 feet', components: 'V, S',
    duration: 'Instantaneous', ritual: false, concentration: false,
    desc: 'A lance of embers streaks toward a creature within range. Make a ranged spell attack against it. On a hit, the target takes 2d8 fire damage.',
    higherLevels: 'The damage increases by 1d8 for each slot level above 1st.',
    classes: ['dnd2014:sorcerer', 'dnd2014:wizard'],
  }

  const list = (key: string, note: string[], example: object, last = false) => [
    `  "${key}": [`,
    ...comment(note),
    ...commentedOut(example),
    `  ]${last ? '' : ','}`,
  ]

  return [
    '{',
    '  "$schema": "pack.schema.json",',
    '',
    '  // Your rule pack. Add entries to the lists below: pack.schema.json describes',
    '  // every field, and an editor like VS Code suggests them as you type.',
    `  // Every id starts with "${id}:". Give an entry "source": "${book}" to switch it`,
    '  // on per campaign under Game Rules > Books, or leave "source" out to have it in',
    '  // every 2014 campaign. Lines starting with // are comments: DM Forge skips them.',
    '  //',
    '  // Each list has a commented-out example. To use one, remove the // at the start',
    '  // of its lines (in VS Code: select them and press Ctrl+/), then save and click',
    '  // Reload in Game Rules. Put a comma between entries when you add more.',
    '',
    `  "id": ${JSON.stringify(id)},`,
    `  "name": ${JSON.stringify(name)},`,
    '  "extends": "dnd2014",',
    '  "version": "1",',
    `  "sources": { ${JSON.stringify(book)}: ${JSON.stringify(name)} },`,
    '',
    ...list('classes', [
      'A whole new class (rare: most packs add subclasses), here one that casts no',
      'spells. "levels" lists the features gained at each level, 1 to 20; each must',
      'be in "features".',
    ], klass),
    ...list('subclasses', [
      'A subclass of any class: "class" names it ("dnd2014:paladin" or one of yours).',
      '"levels" are class levels. "spells" are always prepared ("always") or added to',
      'the class list ("expanded").',
    ], subclass),
    ...list('species', [
      'A species. For a subspecies, add "parent" with its species id (e.g.',
      '"dnd2014:elf") and only what it adds.',
    ], species),
    ...list('backgrounds', [
      'A background. "choices" lets the player pick (here: any one language).',
    ], background),
    ...list('feats', [
      'A feat. "prereq", "summary" and "grants" are optional; a "grants" action puts',
      'it on the player\'s cheat sheet.',
    ], feat),
    ...list('spells', [
      'A spell, on the sorcerer and wizard lists.',
    ], spell, true),
    '}',
    '',
  ].join('\n')
}
