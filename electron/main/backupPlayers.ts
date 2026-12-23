// path: electron/main/backupPlayers.ts
// Players travel with a campaign through backup import: the roster (portal
// logins), what each of them can see (visibility_grants), the items they hold,
// and the local copies of their notes and builds.
//
// Two sources:
//   - the backup's own players, when it has some (a full backup, or a campaign
//     exported from a computer that runs the portal). Their rows point at the
//     backup's ids, so they're remapped with the import's own id maps.
//   - this computer's players, kept when a campaign is REPLACED. Most backups
//     come from a computer without the portal and carry no players at all, so
//     replacing used to delete the roster outright. Their rows point at the
//     campaign that's about to be deleted, so they're matched onto the imported
//     one by what things are called (article titles, map names, pin labels).
//
// Either way a player keeps their id when it's free: the portal server keys
// every account, build and note by it, so a new id would orphan them.
import type Database from 'better-sqlite3'
import { db } from './db'

type Conn = InstanceType<typeof Database>
type Row = Record<string, any>

export type EntityType = 'article' | 'map' | 'poi' | 'shape' | 'layer' | 'shape_layer'
const ENTITY_TYPES: EntityType[] = ['article', 'map', 'poi', 'shape', 'layer', 'shape_layer']

/** Old id → new id, per kind of thing a player can be shown. */
export type IdMaps = Record<EntityType, Map<number, number>>

export interface PlayerSet {
  players: Row[]
  grants: Row[]
  inventory: Row[]
  notes: Row[]
  builds: Row[]
}

export interface WriteSummary {
  players: number
  grants: number
  items: number
  /** Names of what a player could see or held that the new campaign doesn't have. */
  lost: string[]
  /** Players whose id was taken here, so their portal account no longer matches. */
  renumbered: string[]
}

const hasTable = (conn: Conn, table: string) =>
  conn.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table) != null

/** Everything player-related for one campaign. Older databases may lack any of the tables. */
export function readPlayerSet(conn: Conn, campaignId: number): PlayerSet {
  const empty: PlayerSet = { players: [], grants: [], inventory: [], notes: [], builds: [] }
  if (!hasTable(conn, 'players')) return empty
  const players = conn.prepare('SELECT * FROM players WHERE campaign_id = ? ORDER BY id').all(campaignId) as Row[]
  const ofPlayers = (table: string) => hasTable(conn, table)
    ? conn.prepare(`SELECT t.* FROM ${table} t JOIN players p ON p.id = t.player_id WHERE p.campaign_id = ?`).all(campaignId) as Row[]
    : []
  return {
    players,
    grants: hasTable(conn, 'visibility_grants')
      ? conn.prepare('SELECT * FROM visibility_grants WHERE campaign_id = ? ORDER BY id').all(campaignId) as Row[]
      : [],
    inventory: hasTable(conn, 'inventory')
      ? conn.prepare('SELECT * FROM inventory WHERE campaign_id = ? ORDER BY id').all(campaignId) as Row[]
      : [],
    notes: ofPlayers('player_notes'),
    builds: ofPlayers('player_builds'),
  }
}

/**
 * Writes a player set into `campaignId`, with every reference passed through
 * `ids`. Anything that doesn't resolve is left out and named in `lost`.
 * `keepSheetSync` false forgets which build was last copied onto a PC page, so
 * the next sync writes each finished build onto the (new) page again.
 */
export function writePlayerSet(
  set: PlayerSet, campaignId: number, ids: IdMaps,
  opts: { keepSheetSync: boolean; describe: (type: EntityType, oldId: number) => string },
): WriteSummary {
  const summary: WriteSummary = { players: 0, grants: 0, items: 0, lost: [], renumbered: [] }
  const lose = (type: EntityType, oldId: number) => {
    const name = opts.describe(type, oldId)
    if (!summary.lost.includes(name)) summary.lost.push(name)
  }
  const article = (id: number | null | undefined) => (id != null ? ids.article.get(id) ?? null : null)

  const idFree = db.prepare('SELECT 1 FROM players WHERE id = ?')
  const insertPlayer = db.prepare(`
    INSERT INTO players (id, campaign_id, username, display_name, password, pc_article_id, spellbook_extra, created_at)
    VALUES (@id, @campaign_id, @username, @display_name, @password, @pc_article_id, @spellbook_extra,
            COALESCE(@created_at, datetime('now')))
  `)
  const playerMap = new Map<number, number>()
  for (const p of set.players) {
    const keepId = idFree.get(p.id) == null
    if (!keepId) summary.renumbered.push(p.display_name || p.username)
    if (p.pc_article_id != null && article(p.pc_article_id) == null) lose('article', p.pc_article_id)
    const res = insertPlayer.run({
      id: keepId ? p.id : null,
      campaign_id: campaignId,
      username: p.username,
      display_name: p.display_name ?? '',
      password: p.password ?? '',
      pc_article_id: article(p.pc_article_id),
      spellbook_extra: p.spellbook_extra ?? 0,
      created_at: p.created_at ?? null,
    })
    playerMap.set(p.id, Number(res.lastInsertRowid))
    summary.players++
  }

  // A grant with no player is the whole party; one for a player who didn't
  // come along goes with them.
  const insertGrant = db.prepare(`
    INSERT OR IGNORE INTO visibility_grants (campaign_id, entity_type, entity_id, player_id, created_at)
    VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')))
  `)
  for (const g of set.grants) {
    const type = g.entity_type as EntityType
    if (!ENTITY_TYPES.includes(type)) continue
    const playerId = g.player_id == null ? null : playerMap.get(g.player_id)
    if (playerId === undefined) continue
    const entityId = ids[type].get(g.entity_id)
    if (entityId == null) { lose(type, g.entity_id); continue }
    if (insertGrant.run(campaignId, type, entityId, playerId, g.created_at ?? null).changes) summary.grants++
  }

  const insertItem = db.prepare(`
    INSERT OR IGNORE INTO inventory (campaign_id, player_id, article_id, quantity, attuned, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
  `)
  for (const i of set.inventory) {
    const playerId = playerMap.get(i.player_id)
    if (playerId == null) continue
    const articleId = article(i.article_id)
    if (articleId == null) { lose('article', i.article_id); continue }
    if (insertItem.run(campaignId, playerId, articleId, i.quantity ?? 1, i.attuned ?? 0, i.note ?? '', i.created_at ?? null).changes) {
      summary.items++
    }
  }

  // Local copies of what's on the portal server; the next sync refreshes them.
  const insertNote = db.prepare(`
    INSERT OR REPLACE INTO player_notes (player_id, content, version, updated_at, pulled_at)
    VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')))
  `)
  for (const n of set.notes) {
    const playerId = playerMap.get(n.player_id)
    if (playerId != null) insertNote.run(playerId, n.content ?? '', n.version ?? 0, n.updated_at ?? null, n.pulled_at ?? null)
  }
  const insertBuild = db.prepare(`
    INSERT OR REPLACE INTO player_builds (player_id, build, version, updated_at, pulled_at, comments, synced_version, synced_article_id)
    VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, ?)
  `)
  for (const b of set.builds) {
    const playerId = playerMap.get(b.player_id)
    if (playerId == null || b.build == null) continue
    insertBuild.run(
      playerId, b.build, b.version ?? 0, b.updated_at ?? null, b.pulled_at ?? null, b.comments ?? '[]',
      opts.keepSheetSync ? b.synced_version ?? null : null,
      opts.keepSheetSync ? article(b.synced_article_id) : null,
    )
  }
  return summary
}

// ── Matching this computer's campaign onto the imported one ───────────────────
// Ids mean nothing across the two (the backup was remapped on its way in, and
// usually came from another computer). Names do: article titles are unique in a
// campaign, and maps, pins and layers are named within their map. Each kind has
// a precise key and a looser fallback; a thing is matched only when its key
// picks out exactly one thing on each side.

interface Index {
  /** Per kind: id → keys, most precise first. */
  keys: Record<EntityType, Map<number, string[]>>
  /** Per kind: id → a name to show when it can't be matched. */
  names: Record<EntityType, Map<number, string>>
}

const lower = (s: unknown) => String(s ?? '').trim().toLowerCase()
const emptyRecord = <T>(make: () => T) =>
  Object.fromEntries(ENTITY_TYPES.map(t => [t, make()])) as Record<EntityType, T>

/** What a campaign's player-visible things are called, keyed for matching. */
export function indexCampaign(campaignId: number): Index {
  const keys = emptyRecord(() => new Map<number, string[]>())
  const names = emptyRecord(() => new Map<number, string>())

  const titleOf = new Map<number, string>()
  for (const a of db.prepare('SELECT id, title FROM articles WHERE campaign_id = ?').all(campaignId) as Row[]) {
    titleOf.set(a.id, a.title)
    keys.article.set(a.id, [lower(a.title)])
    names.article.set(a.id, a.title)
  }
  const sessionKey = new Map<number, string>()
  for (const s of db.prepare('SELECT id, name, session_number, created_at FROM sessions WHERE campaign_id = ?').all(campaignId) as Row[]) {
    sessionKey.set(s.id, `${s.session_number ?? ''}:${lower(s.name)}`)
  }

  // A map belongs to the campaign, a session or an article.
  const mapKey = new Map<number, string>()
  const maps = db.prepare(`
    SELECT id, name, campaign_id, session_id, article_id, created_at FROM maps
    WHERE campaign_id = ?
       OR session_id IN (SELECT id FROM sessions WHERE campaign_id = ?)
       OR article_id IN (SELECT id FROM articles WHERE campaign_id = ?)
  `).all(campaignId, campaignId, campaignId) as Row[]
  for (const m of maps) {
    const owner = m.article_id != null ? `a:${lower(titleOf.get(m.article_id))}`
      : m.session_id != null ? `s:${sessionKey.get(m.session_id) ?? ''}`
      : 'c'
    const key = `${owner}|${lower(m.name)}`
    mapKey.set(m.id, key)
    keys.map.set(m.id, [key, `${owner}|${m.created_at}`])
    names.map.set(m.id, m.name || 'Untitled map')
  }
  const mapIds = [...mapKey.keys()]
  const onMaps = (table: string, cols: string) => mapIds.length === 0 ? [] as Row[]
    : db.prepare(`SELECT ${cols} FROM ${table} WHERE map_id IN (${mapIds.map(() => '?').join(',')})`).all(...mapIds) as Row[]

  for (const p of onMaps('pois', 'id, map_id, label, x, y')) {
    const at = `${mapKey.get(p.map_id)}|${lower(p.label)}`
    keys.poi.set(p.id, [`${at}|${Number(p.x).toFixed(2)},${Number(p.y).toFixed(2)}`, at])
    names.poi.set(p.id, p.label || 'Unnamed pin')
  }
  for (const s of onMaps('map_shapes', 'id, map_id, label, shape_type, created_at')) {
    const at = `${mapKey.get(s.map_id)}|${lower(s.label)}`
    keys.shape.set(s.id, [`${at}|${s.shape_type}|${s.created_at}`, at])
    names.shape.set(s.id, s.label || 'Unnamed region')
  }
  for (const l of onMaps('map_layers', 'id, map_id, name')) {
    keys.layer.set(l.id, [`${mapKey.get(l.map_id)}|${lower(l.name)}`])
    names.layer.set(l.id, l.name || 'Unnamed layer')
  }
  for (const l of onMaps('map_shape_layers', 'id, map_id, name')) {
    keys.shape_layer.set(l.id, [`${mapKey.get(l.map_id)}|${lower(l.name)}`])
    names.shape_layer.set(l.id, l.name || 'Unnamed layer')
  }
  return { keys, names }
}

/** Old id → new id for everything that matches one-to-one. */
export function matchIndexes(from: Index, to: Index): IdMaps {
  const ids = emptyRecord(() => new Map<number, number>())
  for (const type of ENTITY_TYPES) {
    const unmatched = new Set(from.keys[type].keys())
    const taken = new Set<number>()
    const levels = Math.max(0, ...[...from.keys[type].values()].map(k => k.length))
    for (let level = 0; level < levels; level++) {
      const group = (index: Map<number, string[]>, only: (id: number) => boolean) => {
        const byKey = new Map<string, number[]>()
        for (const [id, keys] of index) {
          if (!only(id) || keys[level] == null) continue
          byKey.set(keys[level], [...(byKey.get(keys[level]) ?? []), id])
        }
        return byKey
      }
      const mine = group(from.keys[type], id => unmatched.has(id))
      const theirs = group(to.keys[type], id => !taken.has(id))
      for (const [key, olds] of mine) {
        const news = theirs.get(key)
        if (olds.length !== 1 || news?.length !== 1) continue
        ids[type].set(olds[0], news[0])
        unmatched.delete(olds[0])
        taken.add(news[0])
      }
    }
  }
  return ids
}

// ── Names for the import summary ──────────────────────────────────────────────

const KIND_WORD: Record<EntityType, string> = {
  article: 'a page', map: 'a map', poi: 'a pin', shape: 'a region', layer: 'a map layer', shape_layer: 'a drawing layer',
}
const NAME_SQL: Record<EntityType, string> = {
  article: 'SELECT title AS n FROM articles WHERE id = ?',
  map: 'SELECT name AS n FROM maps WHERE id = ?',
  poi: 'SELECT label AS n FROM pois WHERE id = ?',
  shape: 'SELECT label AS n FROM map_shapes WHERE id = ?',
  layer: 'SELECT name AS n FROM map_layers WHERE id = ?',
  shape_layer: 'SELECT name AS n FROM map_shape_layers WHERE id = ?',
}

/** Names from an index taken before its campaign was deleted. */
export function describeFrom(index: Index) {
  return (type: EntityType, id: number) => index.names[type].get(id) || KIND_WORD[type]
}

/** Names looked up in a database (the backup's). */
export function describeIn(conn: Conn) {
  return (type: EntityType, id: number) => {
    try { return (conn.prepare(NAME_SQL[type]).get(id) as { n?: string } | undefined)?.n || KIND_WORD[type] }
    catch { return KIND_WORD[type] }
  }
}
