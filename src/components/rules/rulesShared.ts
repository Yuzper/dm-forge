// path: src/components/rules/rulesShared.ts
// Small helpers for the Game Rules page and the Portal tab's rules line.
const KIND_NAMES: Record<string, [string, string]> = {
  classes: ['class', 'classes'], subclasses: ['subclass', 'subclasses'], species: ['species', 'species'],
  backgrounds: ['background', 'backgrounds'], feats: ['feat', 'feats'], spells: ['spell', 'spells'],
  options: ['class option', 'class options'], classSpells: ['spell-list addition', 'spell-list additions'],
  optionalFeatures: ['optional class feature', 'optional class features'],
}

// "41 feats, 14 backgrounds, 2 subclasses"
export function countsText(counts: Record<string, number>): string {
  return Object.entries(counts).sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${n} ${(KIND_NAMES[k] ?? [k, k])[n === 1 ? 0 : 1]}`).join(', ')
}
