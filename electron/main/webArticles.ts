// path: electron/main/webArticles.ts
// Every person or thing in a web is an article. A node nobody linked to an
// existing article gets a *minor* one of its own — a name and a type, nothing
// written yet — so search, the timeline, kin terms (Gender) and Connections all
// see it, while the wiki list keeps it out of the way until the DM promotes it.
//
// Union nodes are joints, not people, and the auto Territory web is rebuilt
// from location articles, so neither ever gets one.
import { db } from './db'
import { syncFactionForNode } from './relationsSync'

// What a web's new node becomes when nobody picked a type: people in family
// trees, hierarchies and networks, happenings in a flow.
const TEMPLATE_ARTICLE_TYPE: Record<string, string> = {
  family_tree: 'character', org_hierarchy: 'character', custom: 'character', flow: 'event',
}
export const articleTypeForTemplate = (template: string): string =>
  TEMPLATE_ARTICLE_TYPE[template] ?? 'character'

// A title no other article in the campaign has (titles are unique, and the wiki
// treats them case-insensitively): the name itself, else "Name (Web)", else
// "Name (Web) 2"… The canvas drops the "(Web)" again inside that web.
export function freeTitle(campaignId: number, name: string, webName: string): string {
  const taken = db.prepare('SELECT 1 FROM articles WHERE campaign_id = ? AND title = ? COLLATE NOCASE LIMIT 1')
  const base = name.trim() || 'Unnamed'
  if (!taken.get(campaignId, base)) return base
  const qualified = `${base} (${webName.trim() || 'Web'})`
  if (!taken.get(campaignId, qualified)) return qualified
  for (let i = 2; ; i++) {
    const t = `${qualified} ${i}`
    if (!taken.get(campaignId, t)) return t
  }
}

/**
 * Gives every node without an article a minor one, named after the node.
 * Scope with `nodeId` or `webId`; with neither it sweeps the whole database
 * (startup, backup import). `articleType` overrides the template's default.
 * Returns the ids of the nodes it linked.
 */
export function ensureNodeArticles(scope: { nodeId?: number; webId?: number } = {}, articleType?: string): number[] {
  const where: string[] = []
  const params: number[] = []
  if (scope.nodeId != null) { where.push('n.id = ?'); params.push(scope.nodeId) }
  if (scope.webId != null) { where.push('w.id = ?'); params.push(scope.webId) }
  const rows = db.prepare(`
    SELECT n.id, n.label, w.name AS web_name, w.template, w.campaign_id
    FROM relation_nodes n
    JOIN relation_webs w ON w.id = n.web_id
    WHERE n.article_id IS NULL AND n.node_type <> 'union' AND w.template <> 'territory'
      ${where.map(c => `AND ${c}`).join(' ')}
    ORDER BY n.id
  `).all(...params) as { id: number; label: string; web_name: string; template: string; campaign_id: number }[]
  if (rows.length === 0) return []

  const insert = db.prepare(`INSERT INTO articles (campaign_id, title, article_type, minor) VALUES (?, ?, ?, 1)`)
  const link = db.prepare('UPDATE relation_nodes SET article_id = ? WHERE id = ?')
  db.transaction(() => {
    for (const r of rows) {
      const title = freeTitle(r.campaign_id, r.label, r.web_name)
      const res = insert.run(r.campaign_id, title, articleType || articleTypeForTemplate(r.template))
      link.run(res.lastInsertRowid, r.id)
    }
  })()
  // Same treatment as linking any character: a web that belongs to a faction
  // hands that faction to its new member.
  for (const r of rows) syncFactionForNode(r.id)
  return rows.map(r => r.id)
}

// Whether a TipTap doc holds any text at all.
function docHasText(raw: string): boolean {
  let found = false
  const walk = (node: any) => {
    if (found || !node || typeof node !== 'object') return
    if (typeof node.text === 'string' && node.text.trim()) { found = true; return }
    for (const child of node.content ?? []) walk(child)
  }
  try { walk(JSON.parse(raw || '{}')) } catch { return true }  // unreadable: assume it matters
  return found
}

/**
 * A minor article that only ever stood in for a node: no node uses it any
 * more, nothing has been written in it, it has no pictures, and nothing else
 * in the campaign points at it (a [[link]], a track value, a map pin, a
 * player's character). Safe to delete along with the node it stood for —
 * anything short of that and it stays, still findable under Minor.
 */
export function isSpentPlaceholder(articleId: number): boolean {
  const a = db.prepare(`
    SELECT id, campaign_id, title, minor, content, portrait_image, cover_image FROM articles WHERE id = ?
  `).get(articleId) as any
  if (!a || !a.minor) return false
  if (a.portrait_image || a.cover_image) return false
  if (docHasText(a.content)) return false
  if (db.prepare('SELECT 1 FROM relation_nodes WHERE article_id = ? LIMIT 1').get(articleId)) return false
  const named = db.prepare(`
    SELECT 1 FROM articles
    WHERE campaign_id = ? AND id <> ? AND (content LIKE ? OR tracks LIKE ? OR tracks LIKE ?)
    LIMIT 1
  `).get(a.campaign_id, articleId, `%"title":"${a.title}"%`, `%"${a.title}"%`,
    // Multi-value tracks hold an escaped JSON array: \"Name\".
    `%\\"${a.title}\\"%`)
  if (named) return false
  if (db.prepare(`SELECT 1 FROM pois WHERE hub_links LIKE ? LIMIT 1`).get(`%"article_id":${articleId}%`)) return false
  if (db.prepare(`SELECT 1 FROM players WHERE pc_article_id = ? LIMIT 1`).get(articleId)) return false
  // A character fighting with its stat block.
  if (db.prepare(`SELECT 1 FROM articles WHERE statblock_source_id = ? LIMIT 1`).get(articleId)) return false
  // Rows that would cascade away with it (its own map, a clock, a combatant, an
  // inventory line) or lose their link (a web that belongs to it).
  for (const table of ['maps', 'clocks', 'combat_creatures', 'inventory', 'relation_webs', 'relation_web_articles']) {
    if (db.prepare(`SELECT 1 FROM ${table} WHERE article_id = ? LIMIT 1`).get(articleId)) return false
  }
  return true
}
