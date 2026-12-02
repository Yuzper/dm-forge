// path: shared/spellText.ts
// Spell text cut into plain runs and the three things worth spotting at a
// glance: dice ("8d6 + 5"), saving throws ("Dexterity saving throw") and
// sizes and distances ("20-foot-radius sphere", "30 feet"). DM Forge's spell
// hover cards and the player portal's spell cards colour these the same way.

export type SpellTextKind = 'dice' | 'save' | 'area'
export interface SpellTextRun { text: string; kind?: SpellTextKind }

// Matches, in one pass:
//  • dice + optional flat modifier (2d4, 6d12, 1d4 + 1, 8d6 + 5)
//  • saving throws (Dexterity saving throw, Constitution saving throw…)
//  • area/range phrases (20-foot-radius sphere, 15-foot cone, 60-foot line, 30 feet…)
// One capturing group, so split() puts every match at an odd index.
const TOKEN_RE =
  /(\d+d\d+(?:\s*\+\s*\d+)?|(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw|\d+[-\s]?(?:foot|feet)\b(?:[-\s](?:radius|diameter|tall|high|wide|long|deep|thick|sphere|cone|line|cube|cylinder|wall|emanation|square)){0,2})/gi

export function splitSpellText(text: string): SpellTextRun[] {
  return text.split(TOKEN_RE).flatMap((part, i): SpellTextRun[] => {
    if (!part) return []
    if (i % 2 === 0) return [{ text: part }]
    const kind: SpellTextKind = /^\d+d\d+/i.test(part) ? 'dice' : /saving\s+throw/i.test(part) ? 'save' : 'area'
    return [{ text: part, kind }]
  })
}
