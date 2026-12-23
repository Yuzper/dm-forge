// path: electron/main/srdArticles.ts
// Which articles came from the SRD: articles.source = 'srd'. The Bestiary sets
// it when it creates a creature; this marks the ones made before the column
// existed (first launch with it), and those in a backup from an older version
// (backup import).
//
// Nothing recorded where those came from, so it's read from what they look like:
// a creature titled like an SRD creature that also has a bundled picture, opens
// the way the Bestiary writes its text, or was made with its campaign (older
// versions could seed a new campaign with starter creatures). A creature the DM wrote under an SRD name later, by hand, has
// none of those and stays theirs.
import srd2014 from '../../src/data/monsters/dnd2014.json'
import srd2024 from '../../src/data/monsters/dnd2024.json'
import { db } from './db'
import { isProtectedImage } from './helpers'

let titles: Set<string> | null = null

interface SrdSet { monsters: { name: string; group?: string; source: string }[] }

// Article titles the SRD sets can produce: group titles and monster names.
function srdTitles(): Set<string> {
  if (!titles) {
    titles = new Set()
    for (const m of [srd2014 as SrdSet, srd2024 as SrdSet].flatMap(s => s.monsters)) {
      if (m.source !== 'SRD') continue
      titles.add(m.name.toLowerCase())
      if (m.group) titles.add(m.group.toLowerCase())
    }
  }
  return titles
}

const SIZE_LINE = /^(Tiny|Small|Medium|Large|Huge|Gargantuan) /

// The Bestiary's text opens with "Name." in bold and its type line in italics
// (creatureContent in src/data/monsters.ts).
function opensLikeBestiary(raw: string): boolean {
  try {
    const first = JSON.parse(raw)?.content?.[0]
    const [name, line] = first?.content ?? []
    return first?.type === 'paragraph'
      && typeof name?.text === 'string' && name.text.endsWith('. ') && (name.marks ?? []).some((m: any) => m.type === 'bold')
      && typeof line?.text === 'string' && SIZE_LINE.test(line.text) && (line.marks ?? []).some((m: any) => m.type === 'italic')
  } catch { return false }
}

/** Mark the SRD creatures among unmarked articles (one campaign, or all). Returns how many. */
export function markSrdArticles(campaignId?: number): number {
  const rows = db.prepare(`
    SELECT a.id, a.title, a.content, a.portrait_image,
           ABS(CAST(strftime('%s', a.created_at) AS INTEGER) - CAST(strftime('%s', c.created_at) AS INTEGER)) AS since_campaign
    FROM articles a JOIN campaigns c ON c.id = a.campaign_id
    WHERE a.article_type = 'creature' AND a.source = '' ${campaignId != null ? 'AND a.campaign_id = ?' : ''}
  `).all(...(campaignId != null ? [campaignId] : [])) as
    { id: number; title: string; content: string; portrait_image: string | null; since_campaign: number | null }[]

  const known = srdTitles()
  const ids = rows
    .filter(r => known.has(r.title.trim().toLowerCase()))
    .filter(r => (r.portrait_image && isProtectedImage(r.portrait_image))
      || opensLikeBestiary(r.content)
      // The old starter seed ran right after the campaign was made.
      || (r.since_campaign != null && r.since_campaign <= 600))
    .map(r => r.id)

  // updated_at stays: nobody edited these.
  const mark = db.prepare(`UPDATE articles SET source = 'srd' WHERE id = ?`)
  db.transaction(() => { for (const id of ids) mark.run(id) })()
  return ids.length
}
