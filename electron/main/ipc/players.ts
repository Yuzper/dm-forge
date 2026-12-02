// path: electron/main/ipc/players.ts
import { ipcMain } from 'electron'
import { db } from '../db'

// Shape drawing-layers are granted separately from POI visit-layers: the two
// live in different tables whose ids overlap, so one 'layer' type couldn't tell
// them apart.
const VALID_TYPES = new Set(['article', 'map', 'poi', 'shape', 'layer', 'shape_layer'])
const assertType = (t: string) => {
  if (!VALID_TYPES.has(t)) throw new Error(`Invalid visibility entity_type: ${t}`)
}

// Grants are polymorphic, so SQLite can't cascade them — whichever module owns
// an entity calls this when it deletes one. Article ids are AUTOINCREMENT and
// never reused, so a stale row is normally just litter; it stops being litter the
// moment a database is restored or merged with explicit ids.
export function purgeGrantsFor(entityType: string, entityId: number) {
  db.prepare('DELETE FROM visibility_grants WHERE entity_type = ? AND entity_id = ?')
    .run(entityType, entityId)
}

export function registerPlayerIPC() {
  // ── Players ─────────────────────────────────────────────────────────────────
  ipcMain.handle('players:get-all', (_e, campaignId: number) => {
    return db.prepare(
      'SELECT * FROM players WHERE campaign_id = ? ORDER BY display_name, username'
    ).all(campaignId)
  })

  ipcMain.handle('players:create', (_e, data: any) => {
    const result = db.prepare(`
      INSERT INTO players (campaign_id, username, display_name, password, pc_article_id)
      VALUES (@campaign_id, @username, @display_name, @password, @pc_article_id)
    `).run({
      display_name: '',
      password: '',
      pc_article_id: null,
      ...data,
    })
    return db.prepare('SELECT * FROM players WHERE id = ?').get(result.lastInsertRowid)
  })

  ipcMain.handle('players:update', (_e, id: number, data: any) => {
    const keys = Object.keys(data)
    if (keys.length) {
      const fields = keys.map(k => `${k} = @${k}`).join(', ')
      db.prepare(`UPDATE players SET ${fields} WHERE id = @id`).run({ ...data, id })
    }
    return db.prepare('SELECT * FROM players WHERE id = ?').get(id)
  })

  ipcMain.handle('players:delete', (_e, id: number) => {
    db.prepare('DELETE FROM players WHERE id = ?').run(id)
  })

  // ── Visibility grants (deny-by-default) ───────────────────────────────────────
  // A grant row = "this entity is visible to this grantee." player_id NULL = party.

  const insertGrant = (campaignId: number, entityType: string, entityId: number, grantee: number | null) => {
    // OR IGNORE leans on the two partial unique indexes (party / per-player).
    db.prepare(`
      INSERT OR IGNORE INTO visibility_grants (campaign_id, entity_type, entity_id, player_id)
      VALUES (?, ?, ?, ?)
    `).run(campaignId, entityType, entityId, grantee)
  }

  const deleteGrant = (entityType: string, entityId: number, grantee: number | null) => {
    if (grantee === null) {
      db.prepare(
        'DELETE FROM visibility_grants WHERE entity_type = ? AND entity_id = ? AND player_id IS NULL'
      ).run(entityType, entityId)
    } else {
      db.prepare(
        'DELETE FROM visibility_grants WHERE entity_type = ? AND entity_id = ? AND player_id = ?'
      ).run(entityType, entityId, grantee)
    }
  }

  ipcMain.handle('visibility:get-grants', (_e, campaignId: number) => {
    return db.prepare('SELECT * FROM visibility_grants WHERE campaign_id = ?').all(campaignId)
  })

  ipcMain.handle('visibility:get-for-entity', (_e, entityType: string, entityId: number) => {
    assertType(entityType)
    return db.prepare(
      'SELECT * FROM visibility_grants WHERE entity_type = ? AND entity_id = ?'
    ).all(entityType, entityId)
  })

  ipcMain.handle('visibility:grant', (_e, campaignId: number, entityType: string, entityId: number, grantee: number | null) => {
    assertType(entityType)
    insertGrant(campaignId, entityType, entityId, grantee ?? null)
  })

  ipcMain.handle('visibility:revoke', (_e, entityType: string, entityId: number, grantee: number | null) => {
    assertType(entityType)
    deleteGrant(entityType, entityId, grantee ?? null)
  })

  // ── Inventory (special items the DM gives a player) ───────────────────────────

  const inventoryRows = (where: string, ...args: any[]) => db.prepare(`
    SELECT i.*, a.title AS article_title, a.article_type
    FROM inventory i JOIN articles a ON a.id = i.article_id
    WHERE ${where} ORDER BY a.title COLLATE NOCASE
  `).all(...args)

  ipcMain.handle('inventory:get-all', (_e, campaignId: number) => inventoryRows('i.campaign_id = ?', campaignId))

  // Who holds one item — what the "Given to" control on an item page edits.
  ipcMain.handle('inventory:set-holders', (_e, campaignId: number, articleId: number, playerIds: number[]) => {
    const keep = new Set(playerIds)
    const tx = db.transaction(() => {
      const current = db.prepare('SELECT id, player_id FROM inventory WHERE article_id = ?').all(articleId) as any[]
      for (const row of current) {
        if (!keep.has(row.player_id)) db.prepare('DELETE FROM inventory WHERE id = ?').run(row.id)
      }
      const insert = db.prepare(
        'INSERT OR IGNORE INTO inventory (campaign_id, player_id, article_id) VALUES (?, ?, ?)')
      for (const pid of keep) insert.run(campaignId, pid, articleId)
    })
    tx()
    return inventoryRows('i.article_id = ?', articleId)
  })

  ipcMain.handle('inventory:update', (_e, id: number, data: { quantity?: number; attuned?: boolean; note?: string }) => {
    const fields: string[] = []
    const values: Record<string, any> = { id }
    if (data.quantity !== undefined) { fields.push('quantity = @quantity'); values.quantity = Math.max(1, Math.floor(data.quantity) || 1) }
    if (data.attuned !== undefined) { fields.push('attuned = @attuned'); values.attuned = data.attuned ? 1 : 0 }
    if (data.note !== undefined) { fields.push('note = @note'); values.note = String(data.note) }
    if (fields.length) db.prepare(`UPDATE inventory SET ${fields.join(', ')} WHERE id = @id`).run(values)
    return inventoryRows('i.id = ?', id)[0] ?? null
  })

  ipcMain.handle('inventory:remove', (_e, id: number) => {
    db.prepare('DELETE FROM inventory WHERE id = ?').run(id)
  })

  // ── Player notes (the DM's read-only copy, pulled from the portal) ───────────

  // The notes of whichever player has this article as their character.
  ipcMain.handle('players:notes-for-article', (_e, articleId: number) => {
    return db.prepare(`
      SELECT p.id AS player_id, p.display_name, p.username, n.content, n.version, n.updated_at, n.pulled_at
      FROM players p JOIN player_notes n ON n.player_id = p.id
      WHERE p.pc_article_id = ?
    `).get(articleId) ?? null
  })

  // Replace an entity's whole audience with the given grantee set, atomically —
  // this is what the audience control on an article/POI/shape calls.
  ipcMain.handle('visibility:set-audience', (_e, campaignId: number, entityType: string, entityId: number, grantees: (number | null)[]) => {
    assertType(entityType)
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM visibility_grants WHERE entity_type = ? AND entity_id = ?').run(entityType, entityId)
      const seen = new Set<string>()
      for (const g of grantees) {
        const key = g === null || g === undefined ? 'party' : String(g)
        if (seen.has(key)) continue
        seen.add(key)
        insertGrant(campaignId, entityType, entityId, g ?? null)
      }
    })
    tx()
  })
}
