// Rules text with dice in gold, saving throws in red and sizes and distances in
// blue, as DM Forge shows spells and items (shared/spellText.ts). Its own file
// so item pages can use it without loading the character builder.
import { splitSpellText } from '../../shared/spellText'

export function Highlighted({ text }: { text: string }) {
  return <>{splitSpellText(text).map((run, i) => (run.kind ? <strong key={i} className={`hl-${run.kind}`}>{run.text}</strong> : run.text))}</>
}
