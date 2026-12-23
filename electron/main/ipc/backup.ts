// path: electron/main/ipc/backup.ts
import { app, dialog, ipcMain } from 'electron'
import path from 'path'
import fs from 'fs'
import { randomUUID } from 'crypto'
import Database from 'better-sqlite3'
import log from 'electron-log'
import { db } from '../db'
import { getMainWindow } from '../window'
import { copyDirContentsAsync, copyFilesWithSkip } from '../helpers'
import { ensureNodeArticles } from '../webArticles'
import { markSrdArticles } from '../srdArticles'
import {
  readPlayerSet, writePlayerSet, indexCampaign, matchIndexes, describeFrom, describeIn,
  type IdMaps, type PlayerSet, type WriteSummary,
} from '../backupPlayers'

// Backup folder layout:
//   manifest.json   { format: 1, type: 'full' | 'campaign', campaignName?, exportedAt, appVersion }
//   dmforge.db      full DB, or a filtered copy holding a single campaign
//   images/         referenced images (campaign) or all non-bundled images (full)
//   sounds/         referenced sounds (campaign) or all sounds (full)
//
// Bundled creature images (creature_*) are never exported — syncCreatureImages
// restores them from app resources on every launch, so they are pure dead weight
// in a backup (and by far the largest fixed cost of the old full copy).

const isBundledCreatureImage = (name: string) => name.startsWith('creature_')

// ── Media collection (campaign export) ─────────────────────────────────────────

// Walk a TipTap doc and collect inline image absolute paths under userData/images.
function inlineImagePaths(contentJson: string, imagesDir: string): string[] {
  const found: string[] = []
  try {
    const walk = (n: any) => {
      if (n?.type === 'image' && typeof n.attrs?.src === 'string') {
        const p = n.attrs.src.startsWith('file://') ? n.attrs.src.slice(7) : n.attrs.src
        if (p.startsWith(imagesDir)) found.push(p)
      }
      if (Array.isArray(n?.content)) n.content.forEach(walk)
    }
    walk(JSON.parse(contentJson))
  } catch {}
  return found
}

// Every image/sound file referenced by rows in the given (already filtered) DB.
function collectCampaignMedia(src: InstanceType<typeof Database>, userDataPath: string) {
  const imagesDir = path.join(userDataPath, 'images')
  const images = new Set<string>()
  const sounds = new Set<string>()

  const addImage = (ref: string | null | undefined) => {
    if (!ref) return
    const abs = ref.startsWith('images/') || ref.startsWith('images\\')
      ? path.join(userDataPath, ref)
      : ref
    const base = path.basename(abs)
    if (!isBundledCreatureImage(base) && fs.existsSync(abs)) images.add(abs)
  }

  for (const r of src.prepare('SELECT image_path, animation_path, content FROM maps').all() as any[]) {
    addImage(r.image_path)
    addImage(r.animation_path)
    inlineImagePaths(r.content || '', imagesDir).forEach(addImage)   // scene bodies
  }
  for (const r of src.prepare('SELECT content, cover_image, portrait_image FROM articles').all() as any[]) {
    addImage(r.cover_image)
    addImage(r.portrait_image)
    inlineImagePaths(r.content, imagesDir).forEach(addImage)
  }
  for (const r of src.prepare('SELECT content FROM pois').all() as any[]) inlineImagePaths(r.content, imagesDir).forEach(addImage)
  for (const r of src.prepare('SELECT content FROM dm_notes_pages').all() as any[]) inlineImagePaths(r.content, imagesDir).forEach(addImage)
  for (const r of src.prepare('SELECT notes FROM sessions').all() as any[]) inlineImagePaths(r.notes || '', imagesDir).forEach(addImage)

  // Board copies plus the whole library shelf — the library is app-wide, so an
  // exported campaign carries the user's imported audio with it.
  for (const table of ['sounds', 'sound_library']) {
    for (const r of src.prepare(`SELECT file_path FROM ${table}`).all() as any[]) {
      const p = r.file_path as string
      if (!p || p.startsWith('default:')) continue
      const abs = path.join(userDataPath, p)
      if (fs.existsSync(abs)) sounds.add(abs)
    }
  }

  return { images, sounds }
}

// ── Import helpers ──────────────────────────────────────────────────────────────

// Rewrite absolute image references inside a TipTap doc to this machine's
// userData/images dir (matched by basename), so campaign backups restore
// cleanly across devices and Windows usernames.
function rewriteDocImagePaths(contentJson: string, imagesDir: string): string {
  try {
    const doc = JSON.parse(contentJson)
    let changed = false
    const walk = (n: any) => {
      if (n?.type === 'image' && typeof n.attrs?.src === 'string') {
        const raw = n.attrs.src.startsWith('file://') ? n.attrs.src.slice(7) : n.attrs.src
        if (/[/\\]images[/\\]/.test(raw)) {
          const dest = path.join(imagesDir, path.basename(raw))
          const next = `file://${dest}`
          if (n.attrs.src !== next) { n.attrs.src = next; changed = true }
        }
      }
      if (Array.isArray(n?.content)) n.content.forEach(walk)
    }
    walk(doc)
    return changed ? JSON.stringify(doc) : contentJson
  } catch { return contentJson }
}

// Absolute cover/portrait path → same basename under this machine's images dir.
function rewriteImageRef(ref: string | null, imagesDir: string): string | null {
  if (!ref) return ref
  if (ref.startsWith('images/') || ref.startsWith('images\\')) return ref // relative — fine as-is
  return path.join(imagesDir, path.basename(ref))
}

export function registerBackupIPC() {

  // ── Export ────────────────────────────────────────────────────────────────────
  // campaignId null/undefined → full backup; otherwise a single-campaign backup.

  ipcMain.handle('backup:export', async (_e, campaignId?: number | null) => {
    const mainWindow = getMainWindow()
    if (!mainWindow) return { success: false, error: 'No window' }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Backup Destination Folder',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths.length) return { success: false, canceled: true }

    try {
      const userDataPath = app.getPath('userData')
      const date = new Date().toISOString().slice(0, 10)
      db.pragma('wal_checkpoint(TRUNCATE)')
      const dbSrc = path.join(userDataPath, 'dmforge.db')

      if (campaignId == null) {
        // Full backup — everything except bundled creature images.
        const backupDir = path.join(result.filePaths[0], `dm-forge-backup-${date}`)
        fs.mkdirSync(backupDir, { recursive: true })
        if (fs.existsSync(dbSrc)) fs.copyFileSync(dbSrc, path.join(backupDir, 'dmforge.db'))
        const img = await copyDirContentsAsync(
          path.join(userDataPath, 'images'), path.join(backupDir, 'images'), isBundledCreatureImage)
        const snd = await copyDirContentsAsync(
          path.join(userDataPath, 'sounds'), path.join(backupDir, 'sounds'))
        for (const [what, res] of [['image', img], ['sound', snd]] as const) {
          if (res.failed.length) log.warn(`Backup export: ${res.failed.length} ${what}(s) failed: ${res.failed.join(', ')}`)
        }
        fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify({
          format: 1, type: 'full', exportedAt: new Date().toISOString(), appVersion: app.getVersion(),
        }, null, 2))
        return { success: true, path: backupDir, failedImages: img.failed.length + snd.failed.length }
      }

      // Single-campaign backup — filtered DB + only referenced media.
      const campaign = db.prepare('SELECT id, name FROM campaigns WHERE id = ?').get(campaignId) as any
      if (!campaign) return { success: false, error: 'Campaign not found' }
      const slug = campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'campaign'
      const backupDir = path.join(result.filePaths[0], `dm-forge-campaign-${slug}-${date}`)
      fs.mkdirSync(backupDir, { recursive: true })

      // Copy the whole DB, then strip every other campaign on the copy. All
      // domain tables cascade from campaigns, so one DELETE + VACUUM does it.
      const backupDb = path.join(backupDir, 'dmforge.db')
      fs.copyFileSync(dbSrc, backupDb)
      const filtered = new Database(backupDb)
      try {
        filtered.pragma('journal_mode = DELETE') // no WAL sidecar files in the backup
        filtered.pragma('foreign_keys = ON')
        filtered.prepare('DELETE FROM campaigns WHERE id != ?').run(campaignId)
        filtered.exec('VACUUM')

        const { images, sounds } = collectCampaignMedia(filtered, userDataPath)
        const jobs = [
          ...[...images].map(src => ({ src, dst: path.join(backupDir, 'images', path.basename(src)) })),
          ...[...sounds].map(src => ({ src, dst: path.join(backupDir, 'sounds', path.basename(src)) })),
        ]
        const res = await copyFilesWithSkip(jobs)
        if (res.failed.length) log.warn(`Campaign export: ${res.failed.length} file(s) failed: ${res.failed.join(', ')}`)

        fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify({
          format: 1, type: 'campaign', campaignName: campaign.name,
          exportedAt: new Date().toISOString(), appVersion: app.getVersion(),
        }, null, 2))
        return { success: true, path: backupDir, failedImages: res.failed.length }
      } finally {
        filtered.close()
      }
    } catch (err: any) {
      log.error(`Backup export failed: ${err?.message ?? err}`)
      return { success: false, error: err.message }
    }
  })

  // ── Import ────────────────────────────────────────────────────────────────────
  // Every backup — single-campaign or full — is merged alongside the existing
  // campaigns; nothing is ever wiped and no restart is needed. The importer
  // loops whatever campaigns the backup DB contains. Duplicates (matched by
  // campaign uuid, falling back to name for pre-uuid backups) prompt the user
  // to keep the current campaign or replace it with the imported one; a
  // replace keeps this computer's players unless the user unticks that.

  ipcMain.handle('backup:import', async () => {
    const mainWindow = getMainWindow()
    if (!mainWindow) return { success: false, error: 'No window' }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Backup Folder',
      properties: ['openDirectory'],
    })
    if (result.canceled || !result.filePaths.length) return { success: false, canceled: true }
    const backupDir = result.filePaths[0]
    const backupDb = path.join(backupDir, 'dmforge.db')
    if (!fs.existsSync(backupDb)) {
      return { success: false, error: 'No dmforge.db found in the selected folder' }
    }

    try {
      const userDataPath = app.getPath('userData')
      const imagesDir = path.join(userDataPath, 'images')

      // Media first: files already present are skipped (names are timestamped,
      // so a same-name file is the same file); anything missing is copied in.
      const img = await copyDirContentsAsync(path.join(backupDir, 'images'), imagesDir)
      const snd = await copyDirContentsAsync(path.join(backupDir, 'sounds'), path.join(userDataPath, 'sounds'))
      if (img.failed.length || snd.failed.length) {
        log.warn(`Backup import: ${img.failed.length + snd.failed.length} media file(s) failed to copy`)
      }

      const src = new Database(backupDb, { readonly: true })
      const imported: string[] = []
      const replaced: string[] = []
      const skipped: string[] = []
      const notes: string[] = []
      try {
        const srcCampaigns = src.prepare('SELECT * FROM campaigns').all() as any[]
        if (srcCampaigns.length === 0) return { success: false, error: 'Backup contains no campaigns' }

        // The sound library is app-wide, so it merges once regardless of how many
        // campaigns the backup holds. Entries already on this machine (same file)
        // are left as they are; older backups have no library table at all.
        importSoundLibrary(src)

        for (const srcCampaign of srcCampaigns) {
          // Duplicate detection: uuid is the stable identity; pre-uuid backups
          // fall back to a case-insensitive name match.
          const dup = (srcCampaign.uuid
            ? db.prepare('SELECT id, name FROM campaigns WHERE uuid = ?').get(srcCampaign.uuid)
            : db.prepare('SELECT id, name FROM campaigns WHERE name = ? COLLATE NOCASE').get(srcCampaign.name)) as any

          if (dup) {
            // Players are the one part a backup from another computer usually
            // lacks: the portal (and so the roster) lives on this one. Offer to
            // keep them, ticked, whenever there are some to lose.
            const ours = (db.prepare('SELECT COUNT(*) AS c FROM players WHERE campaign_id = ?').get(dup.id) as { c: number }).c
            const theirs = readPlayerSet(src, srcCampaign.id).players.length
            const { response, checkboxChecked } = await dialog.showMessageBox(mainWindow, {
              type: 'question',
              title: 'Campaign already exists',
              message: `"${srcCampaign.name}" already exists in your library.`,
              detail: 'Keep your current campaign and skip this one, or replace it with the version from the backup?'
                + (ours === 0 ? ''
                  : theirs === 0
                    ? '\n\nThe backup has no players. Leave the box ticked to keep yours: their portal logins, the pages they can see and the items they hold.'
                    : `\n\nThe backup has players of its own (${theirs}). Ticked, yours are kept instead of them.`),
              ...(ours > 0 ? { checkboxLabel: `Keep this computer’s players (${ours})`, checkboxChecked: true } : {}),
              buttons: ['Keep current', 'Replace with imported'],
              defaultId: 0,
              cancelId: 0,
              noLink: true,
            })
            if (response === 0) { skipped.push(srcCampaign.name); continue }
            // Replace: drop the current campaign (cascades all its rows), then
            // import the backup version. Image files on disk are left alone —
            // the imported version typically references the same filenames.
            // One transaction, so a failed import leaves the current campaign.
            notes.push(...db.transaction(() => {
              const kept = ours > 0 && checkboxChecked
                ? { set: readPlayerSet(db, dup.id), index: indexCampaign(dup.id) }
                : null
              db.prepare('DELETE FROM campaigns WHERE id = ?').run(dup.id)
              return importWithPlayers(src, srcCampaign, imagesDir, kept)
            })())
            replaced.push(srcCampaign.name)
          } else {
            notes.push(...db.transaction(() => importWithPlayers(src, srcCampaign, imagesDir, null))())
            imported.push(srcCampaign.name)
          }
        }
      } finally {
        src.close()
      }

      return { success: true, imported, replaced, skipped, notes }
    } catch (err: any) {
      log.error(`Backup import failed: ${err?.message ?? err}`)
      return { success: false, error: err.message }
    }
  })
}

// ── Sound library merge ─────────────────────────────────────────────────────────
// Additive: an entry whose file is already on the shelf is skipped, so importing
// the same backup twice doesn't duplicate rows. Bundled `default:` refs are
// skipped too — they're seeded from the app itself on every launch.

function importSoundLibrary(src: InstanceType<typeof Database>) {
  try {
    const hasTable = src.prepare(
      "SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table' AND name = 'sound_library'"
    ).get() as { c: number }
    if (hasTable.c === 0) return

    const existing = new Set(
      (db.prepare('SELECT file_path FROM sound_library').all() as any[]).map(r => r.file_path)
    )
    const rows = (src.prepare('SELECT * FROM sound_library').all() as any[])
      .filter(r => r.file_path && !r.file_path.startsWith('default:') && !existing.has(r.file_path))
    if (rows.length === 0) return

    const { m } = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM sound_library').get() as { m: number }
    const insert = db.prepare(`
      INSERT INTO sound_library (name, category, file_path, hotkey, volume, loop, sort_order)
      VALUES (@name, @category, @file_path, @hotkey, @volume, @loop, @sort_order)
    `)
    let order = m + 1
    db.transaction(() => {
      for (const r of rows) {
        insert.run({
          name: r.name, category: r.category, file_path: r.file_path,
          hotkey: r.hotkey ?? '', volume: r.volume ?? 1, loop: r.loop ?? 0,
          sort_order: order++,
        })
      }
    })()
    log.info(`Backup import: merged ${rows.length} sound library entr(ies)`)
  } catch (e) {
    log.warn('Sound library import failed:', e)
  }
}

// ── Players ─────────────────────────────────────────────────────────────────────
// Imports one campaign, then its players: this computer's (`kept`, read from the
// campaign being replaced before it was deleted) or else the backup's own. See
// backupPlayers.ts. Returns lines for the import summary.

type KeptPlayers = { set: PlayerSet; index: ReturnType<typeof indexCampaign> }

function importWithPlayers(
  src: InstanceType<typeof Database>,
  srcCampaign: any,
  imagesDir: string,
  kept: KeptPlayers | null,
): string[] {
  const res = importOneCampaign(src, srcCampaign, imagesDir)
  if (kept) {
    // The imported pages replace the ones builds were copied onto, so the next
    // sync writes each finished build onto them again.
    const ids = matchIndexes(kept.index, indexCampaign(res.campaignId))
    return summarize(res.name, 'kept', writePlayerSet(kept.set, res.campaignId, ids,
      { keepSheetSync: false, describe: describeFrom(kept.index) }))
  }
  const theirs = readPlayerSet(src, srcCampaign.id)
  if (theirs.players.length === 0) return []
  return summarize(res.name, 'backup', writePlayerSet(theirs, res.campaignId, res.ids,
    { keepSheetSync: true, describe: describeIn(src) }))
}

function summarize(name: string, from: 'kept' | 'backup', s: WriteSummary): string[] {
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const list = (names: string[]) => names.length > 7
    ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more`
    : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('')
  const lines = [
    `${name}: ${from === 'kept' ? 'kept this computer’s' : 'brought'} ${count(s.players, 'player')}`
    + ` (${count(s.grants, 'share')}, ${count(s.items, 'given item')})${from === 'backup' ? ' from the backup' : ''}.`,
  ]
  if (s.lost.length) {
    lines.push(`${from === 'kept' ? 'Not in the backup, so no longer shared or held' : 'Missing from the backup'}: ${list(s.lost)}.`)
  }
  if (s.renumbered.length) {
    lines.push(s.renumbered.length === 1
      ? `${s.renumbered[0]} got a new player number here, so the portal won’t recognise their login.`
      : `${list(s.renumbered)} got new player numbers here, so the portal won’t recognise their logins.`)
  }
  return lines
}

// ── Campaign merge import ───────────────────────────────────────────────────────
// Imports ONE campaign from the source DB into the live DB, remapping every id.
// The source may contain several campaigns (a full backup): direct tables are
// filtered by campaign_id, child tables by whether their parent got remapped.

function importOneCampaign(
  src: InstanceType<typeof Database>,
  srcCampaign: any,
  imagesDir: string,
): { name: string; campaignId: number; ids: IdMaps } {
  {
    // Column intersection guard: the backup may come from an older app version
    // with fewer columns. Insert only columns both DBs know about (minus id).
    const destCols = new Map<string, Set<string>>()
    const colsFor = (table: string): Set<string> => {
      if (!destCols.has(table)) {
        destCols.set(table, new Set((db.pragma(`table_info(${table})`) as any[]).map(c => c.name)))
      }
      return destCols.get(table)!
    }
    const stmtCache = new Map<string, ReturnType<typeof db.prepare>>()
    const insertRow = (table: string, row: Record<string, any>): number => {
      const cols = Object.keys(row).filter(k => k !== 'id' && colsFor(table).has(k))
      const key = `${table}:${cols.join(',')}`
      let stmt = stmtCache.get(key)
      if (!stmt) {
        stmt = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(c => `@${c}`).join(', ')})`)
        stmtCache.set(key, stmt)
      }
      const clean: Record<string, any> = {}
      for (const c of cols) clean[c] = row[c]
      return Number(stmt.run(clean).lastInsertRowid)
    }
    const all = (table: string) => src.prepare(`SELECT * FROM ${table}`).all() as any[]
    // Same, but yields nothing when the source predates the table entirely.
    const allOptional = (table: string): any[] => {
      const exists = src.prepare(
        `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`
      ).get(table)
      return exists ? all(table) : []
    }
    const mine = (table: string) =>
      src.prepare(`SELECT * FROM ${table} WHERE campaign_id = ?`).all(srcCampaign.id) as any[]

    // Suffix the name only when it collides with a *different* campaign.
    let name = srcCampaign.name
    const nameTaken = db.prepare('SELECT COUNT(*) AS c FROM campaigns WHERE name = ?')
    if ((nameTaken.get(name) as any).c > 0) {
      const date = new Date().toISOString().slice(0, 10)
      name = `${srcCampaign.name} (imported ${date})`
      let n = 2
      while ((nameTaken.get(name) as any).c > 0) name = `${srcCampaign.name} (imported ${date} ${n++})`
    }

    const run = db.transaction(() => {
      const campaignId = insertRow('campaigns', { ...srcCampaign, name, uuid: srcCampaign.uuid ?? randomUUID() })

      const arcMap = new Map<number, number>()
      for (const r of mine('arcs')) arcMap.set(r.id, insertRow('arcs', { ...r, campaign_id: campaignId }))

      // Game Rules: the campaign's custom spells (books and removed spells are
      // columns on the campaign row, copied above). Older backups have none.
      for (const r of allOptional('custom_spells')) {
        if (r.campaign_id === srcCampaign.id) insertRow('custom_spells', { ...r, campaign_id: campaignId })
      }
      // ...and its other Home Brew (classes, subclasses, species, backgrounds, feats).
      for (const r of allOptional('homebrew_entries')) {
        if (r.campaign_id === srcCampaign.id) insertRow('homebrew_entries', { ...r, campaign_id: campaignId })
      }

      const boardMap = new Map<number, number>()
      for (const r of mine('sound_boards')) boardMap.set(r.id, insertRow('sound_boards', { ...r, campaign_id: campaignId }))
      for (const r of all('sounds')) {
        const boardId = boardMap.get(r.board_id)
        if (boardId != null) insertRow('sounds', { ...r, board_id: boardId })
      }

      const lootMap = new Map<number, number>()
      for (const r of mine('loot_tables')) lootMap.set(r.id, insertRow('loot_tables', { ...r, campaign_id: campaignId }))
      const remapLoot = (id: number | null) => (id != null ? lootMap.get(id) ?? null : null)

      const sessionMap = new Map<number, number>()
      for (const r of mine('sessions')) {
        sessionMap.set(r.id, insertRow('sessions', {
          ...r,
          campaign_id: campaignId,
          arc_id: r.arc_id != null ? arcMap.get(r.arc_id) ?? null : null,
          soundboard_id: r.soundboard_id != null ? boardMap.get(r.soundboard_id) ?? null : null,
          notes: rewriteDocImagePaths(r.notes || '', imagesDir),
        }))
      }

      const articleMap = new Map<number, number>()
      for (const r of mine('articles')) {
        articleMap.set(r.id, insertRow('articles', {
          ...r,
          campaign_id: campaignId,
          loot_table_id: remapLoot(r.loot_table_id),
          content: rewriteDocImagePaths(r.content, imagesDir),
          cover_image: rewriteImageRef(r.cover_image, imagesDir),
          portrait_image: rewriteImageRef(r.portrait_image, imagesDir),
          // Points at an article id in the backup: set below, once every
          // article has its new id.
          statblock_source_id: null,
        }))
      }
      // A character using a creature's stat block keeps that link, to the
      // creature's copy in this campaign.
      const setStatblockSource = db.prepare('UPDATE articles SET statblock_source_id = ? WHERE id = ?')
      for (const r of mine('articles')) {
        if (r.statblock_source_id == null) continue
        const to = articleMap.get(r.statblock_source_id)
        if (to != null) setStatblockSource.run(to, articleMap.get(r.id))
      }

      const mapMap = new Map<number, number>()
      for (const r of all('maps')) {
        // Maps have three possible owners — the row belongs to this campaign
        // only if one of them resolved into our remap tables.
        const owned = (r.campaign_id != null && r.campaign_id === srcCampaign.id)
          || (r.session_id != null && sessionMap.has(r.session_id))
          || (r.article_id != null && articleMap.has(r.article_id))
        if (!owned) continue
        mapMap.set(r.id, insertRow('maps', {
          ...r,
          campaign_id: r.campaign_id != null ? campaignId : null,
          session_id: r.session_id != null ? sessionMap.get(r.session_id) ?? null : null,
          article_id: r.article_id != null ? articleMap.get(r.article_id) ?? null : null,
        }))
      }

      const layerMap = new Map<number, number>()
      for (const r of all('map_layers')) {
        const mapId = mapMap.get(r.map_id)
        if (mapId != null) layerMap.set(r.id, insertRow('map_layers', { ...r, map_id: mapId }))
      }

      const remapHubLinks = (raw: string): string => {
        try {
          const links = JSON.parse(raw || '[]')
          for (const l of links) {
            if (l.type === 'wiki' && l.article_id != null) l.article_id = articleMap.get(l.article_id) ?? l.article_id
            if (l.type === 'session' && l.session_id != null) l.session_id = sessionMap.get(l.session_id) ?? l.session_id
          }
          return JSON.stringify(links)
        } catch { return raw }
      }

      const poiMap = new Map<number, number>()
      for (const r of all('pois')) {
        const mapId = mapMap.get(r.map_id)
        if (mapId == null) continue
        poiMap.set(r.id, insertRow('pois', {
          ...r,
          map_id: mapId,
          layer_id: r.layer_id != null ? layerMap.get(r.layer_id) ?? null : null,
          loot_table_id: remapLoot(r.loot_table_id),
          hub_links: remapHubLinks(r.hub_links),
          content: rewriteDocImagePaths(r.content, imagesDir),
        }))
      }

      // Drawing layers + shapes. Backups predating the shapes feature have no
      // such tables, so read through allOptional rather than crashing the import.
      const shapeLayerMap = new Map<number, number>()
      for (const r of allOptional('map_shape_layers')) {
        const mapId = mapMap.get(r.map_id)
        if (mapId != null) shapeLayerMap.set(r.id, insertRow('map_shape_layers', { ...r, map_id: mapId }))
      }
      const shapeMap = new Map<number, number>()
      for (const r of allOptional('map_shapes')) {
        const mapId = mapMap.get(r.map_id)
        if (mapId == null) continue
        shapeMap.set(r.id, insertRow('map_shapes', {
          ...r,
          map_id: mapId,
          layer_id: r.layer_id != null ? shapeLayerMap.get(r.layer_id) ?? null : null,
          hub_links: remapHubLinks(r.hub_links),
          content: rewriteDocImagePaths(r.content, imagesDir),
        }))
      }

      // Session↔map visit links — all three ends must have remapped.
      for (const r of all('session_maps')) {
        const sid = sessionMap.get(r.session_id)
        const mid = mapMap.get(r.map_id)
        const lid = layerMap.get(r.layer_id)
        if (sid != null && mid != null && lid != null) {
          insertRow('session_maps', { ...r, session_id: sid, map_id: mid, layer_id: lid })
        }
      }

      const encMap = new Map<number, number>()
      for (const r of all('combat_encounters')) {
        const poiId = poiMap.get(r.poi_id)
        if (poiId != null) encMap.set(r.id, insertRow('combat_encounters', { ...r, poi_id: poiId }))
      }
      for (const r of all('combat_creatures')) {
        const encId = encMap.get(r.encounter_id)
        const artId = articleMap.get(r.article_id)
        if (encId != null && artId != null) {
          insertRow('combat_creatures', {
            ...r, encounter_id: encId, article_id: artId,
            variant_loot_table_id: remapLoot(r.variant_loot_table_id),
          })
        }
      }

      const groupMap = new Map<number, number>()
      for (const r of mine('dm_notes_groups')) groupMap.set(r.id, insertRow('dm_notes_groups', { ...r, campaign_id: campaignId }))
      for (const r of mine('dm_notes_pages')) {
        insertRow('dm_notes_pages', {
          ...r,
          campaign_id: campaignId,
          group_id: r.group_id != null ? groupMap.get(r.group_id) ?? null : null,
          session_id: r.session_id != null ? sessionMap.get(r.session_id) ?? null : null,
          content: rewriteDocImagePaths(r.content, imagesDir),
        })
      }

      const webMap = new Map<number, number>()
      for (const r of mine('relation_webs')) {
        webMap.set(r.id, insertRow('relation_webs', {
          ...r,
          campaign_id: campaignId,
          article_id: r.article_id != null ? articleMap.get(r.article_id) ?? null : null,
        }))
      }
      const nodeMap = new Map<number, number>()
      for (const r of all('relation_nodes')) {
        const webId = webMap.get(r.web_id)
        if (webId == null) continue
        nodeMap.set(r.id, insertRow('relation_nodes', {
          ...r,
          web_id: webId,
          article_id: r.article_id != null ? articleMap.get(r.article_id) ?? null : null,
        }))
      }
      for (const r of all('relation_edges')) {
        const from = nodeMap.get(r.from_node_id), to = nodeMap.get(r.to_node_id)
        if (from != null && to != null) {
          insertRow('relation_edges', { ...r, web_id: webMap.get(r.web_id), from_node_id: from, to_node_id: to })
        }
      }
      for (const r of all('relation_web_articles')) {
        const webId = webMap.get(r.web_id), artId = articleMap.get(r.article_id)
        if (webId != null && artId != null) {
          db.prepare('INSERT OR IGNORE INTO relation_web_articles (web_id, article_id) VALUES (?, ?)').run(webId, artId)
        }
      }

      // Progress clocks — attached ones follow their remapped article; a clock
      // whose article didn't import becomes campaign-level rather than vanishing.
      // Older backups predate the table, so probe before querying.
      const srcHasClocks = src.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'clocks'`).get() != null
      if (srcHasClocks) {
        for (const r of mine('clocks')) {
          insertRow('clocks', {
            ...r,
            campaign_id: campaignId,
            article_id: r.article_id != null ? articleMap.get(r.article_id) ?? null : null,
          })
        }
      }
      // Everything a player can be shown, for the players that follow.
      const ids: IdMaps = {
        article: articleMap, map: mapMap, poi: poiMap,
        shape: shapeMap, layer: layerMap, shape_layer: shapeLayerMap,
      }
      return { campaignId, ids }
    })
    const { campaignId: newCampaignId, ids } = run()
    // A backup from before every web node was an article can still hold bare
    // nodes — they get their minor articles now, as at launch.
    ensureNodeArticles()
    // One from before articles.source: its SRD creatures are marked, as on the
    // launch that added the column. Only this campaign's, so nothing the DM
    // marked as homebrew elsewhere is marked again.
    markSrdArticles(newCampaignId)

    return { name, campaignId: newCampaignId, ids }
  }
}
