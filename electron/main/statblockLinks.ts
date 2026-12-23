// path: electron/main/statblockLinks.ts
// A character can use a creature's stat block (articles.statblock_source_id +
// statblock_variant): the NPC "Vorzag" fights as the Goblin article's Goblin
// Boss, and an edit to the Goblin reaches Vorzag too.
//
// Everything that reads a character's stat block goes through articles:get (the
// editor, combat picker, stat block overlay and pop-out, encounter balancer) or
// the combat queries, so resolving there is enough: they all see the
// creature's block, with the variant's CR on it. The character's own column
// keeps a copy (the editor writes one when linking), which is what stays if
// the link is dropped or the creature deleted (ON DELETE SET NULL).
import { db } from './db'

export interface ResolvedStatblock {
  /** The variant's stat block as JSON, its CR filled in from the variant. */
  statblock: string
  variantName: string
  /** The stored variant is gone: the first one stands in. */
  missingVariant: boolean
}

/**
 * The stat block a link points at: the variant with that id, else the first
 * (missingVariant), or the creature's legacy single block. Null when the
 * creature is gone or has no stat block.
 */
export function resolveStatblockLink(sourceId: number | null | undefined, variantId: string | null | undefined): ResolvedStatblock | null {
  if (sourceId == null) return null
  const src = db.prepare('SELECT title, statblock FROM articles WHERE id = ?').get(sourceId) as
    { title: string; statblock: string } | undefined
  if (!src) return null
  let parsed: any
  try { parsed = JSON.parse(src.statblock || '{}') } catch { return null }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return null
    const found = variantId ? parsed.find((v: any) => v && v.id === variantId) : undefined
    const v = found ?? parsed[0]
    let sb: any = v?.statblock ?? {}
    if (typeof sb === 'string') { try { sb = JSON.parse(sb) } catch { sb = {} } }
    return {
      statblock: JSON.stringify({ ...sb, cr: v?.cr || sb.cr || '' }),
      variantName: v?.name || src.title,
      missingVariant: !!variantId && !found,
    }
  }
  if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length === 0) return null
  return { statblock: JSON.stringify(parsed), variantName: src.title, missingVariant: false }
}

/** An articles row with its stat block swapped for the linked one, when it has a live link. */
export function withLinkedStatblock<T>(row: T): T {
  const r = row as any
  if (!r || r.statblock_source_id == null) return row
  const resolved = resolveStatblockLink(r.statblock_source_id, r.statblock_variant)
  return resolved ? { ...r, statblock: resolved.statblock } : row
}
