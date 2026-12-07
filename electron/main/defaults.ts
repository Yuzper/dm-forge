// path: electron/main/defaults.ts
import path from 'path'
import fs from 'fs'
import log from 'electron-log'
import { db } from './db'

// ── Bundled starter sounds ──────────────────────────────────────────────────────
// Audio shipped under src/data/soundboard/{ambient,music,effects} seeds the
// central sound library on launch (see seedSoundLibrary below) — one row per file,
// referenced as `default:<folder>/<file>` so it resolves against the app dir
// instead of userData. Name derived from filename.

const DEFAULT_SOUND_EXTS = new Set(['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aac', '.webm'])
const DEFAULT_SOUND_FOLDERS: { folder: string; category: string }[] = [
  { folder: 'ambient', category: 'ambience' },
  { folder: 'music',   category: 'music' },
  { folder: 'effects', category: 'effect' },
]

export function defaultSoundboardDir(): string | null {
  const candidates = [
    path.join(__dirname, '../../src/data/soundboard'),     // dev (__dirname = out/main)
    path.join(__dirname, '../renderer/soundboard'),        // packaged renderer copy, if present
    path.join(process.resourcesPath ?? '', 'soundboard'),  // prod (extraResources)
  ]
  return candidates.find(p => fs.existsSync(p)) ?? null
}

function defaultCreaturesDir(): string | null {
  const candidates = [
    path.join(__dirname, '../../src/data/creatures'),      // dev
    path.join(process.resourcesPath ?? '', 'creatures'),   // prod (extraResources)
  ]
  return candidates.find(p => fs.existsSync(p)) ?? null
}

/** Make sure every bundled creature image exists in userData/images/ as creature_*.
 *  Creature articles store the absolute path of that copy, so the copy has to be
 *  there. Missing ones are restored on every launch -- a file lost to a manual
 *  cleanup, a failed copy or an old delete comes back -- and existing ones are
 *  left alone. (This used to skip anything already seeded once, so a deleted
 *  portrait stayed deleted; the app itself can no longer delete them, see
 *  isProtectedImage in helpers.ts.) */
export function syncCreatureImages(imagesPath: string) {
  const src = defaultCreaturesDir()
  if (!src) return
  const mark = db.prepare('INSERT OR IGNORE INTO creature_images_seeded (file) VALUES (?)')
  for (const file of fs.readdirSync(src)) {
    if (file === 'version') continue
    const destFile = path.join(imagesPath, `creature_${file}`)
    try {
      if (!fs.existsSync(destFile)) fs.copyFileSync(path.join(src, file), destFile)
      mark.run(file)
    } catch {}
  }
}

/** Returns a map of lowercased-hyphenated name → relative image path for all bundled creature images. */
export function buildCreatureImageMap(imagesPath: string): Record<string, string> {
  const map: Record<string, string> = {}
  try {
    for (const file of fs.readdirSync(imagesPath)) {
      if (!file.startsWith('creature_')) continue
      const name = path.basename(file, path.extname(file)).replace(/^creature_/, '').toLowerCase()
      map[name] = `images/${file}`
    }
  } catch {}
  return map
}

export function deriveSoundName(filename: string): string {
  const ext  = path.extname(filename)
  return filename
    .slice(0, filename.length - ext.length)
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase())
}

export function scanDefaultSounds(): { category: string; name: string; url: string; ref: string }[] {
  const baseDir = defaultSoundboardDir()
  if (!baseDir) return []
  const out: { category: string; name: string; url: string; ref: string }[] = []
  for (const { folder, category } of DEFAULT_SOUND_FOLDERS) {
    const dir = path.join(baseDir, folder)
    if (!fs.existsSync(dir)) continue
    let entries: string[] = []
    try { entries = fs.readdirSync(dir) } catch { continue }
    for (const entry of entries.sort((a, b) => a.localeCompare(b))) {
      if (!DEFAULT_SOUND_EXTS.has(path.extname(entry).toLowerCase())) continue
      out.push({
        category,
        name: deriveSoundName(entry),
        url: `file://${path.join(dir, entry)}`,
        ref: `default:${folder}/${entry}`,   // stable reference for "Add to board"
      })
    }
  }
  return out
}

/** Offer every bundled sound to the central library, once per ref.
 *  A ref that was seeded before is skipped, so a starter sound the user deleted
 *  stays deleted while a newly shipped one appears on the next launch. */
export function seedSoundLibrary() {
  const bundled = scanDefaultSounds()
  if (bundled.length === 0) return
  try {
    const seeded = new Set(
      (db.prepare('SELECT ref FROM sound_library_seeded').all() as { ref: string }[]).map(r => r.ref)
    )
    const fresh = bundled.filter(s => !seeded.has(s.ref))
    if (fresh.length === 0) return

    const { m } = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM sound_library').get() as { m: number }
    const insert = db.prepare(`
      INSERT INTO sound_library (name, category, file_path, loop, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `)
    const mark = db.prepare('INSERT OR IGNORE INTO sound_library_seeded (ref) VALUES (?)')
    let order = m + 1
    db.transaction(() => {
      for (const s of fresh) {
        insert.run(s.name, s.category, s.ref, s.category === 'effect' ? 0 : 1, order++)
        mark.run(s.ref)
      }
    })()
    log.info(`Sound library: seeded ${fresh.length} bundled sound(s)`)
  } catch (e) {
    log.warn('Sound library seeding failed:', e)
  }
}

export function loadDefaultLootTables(): any[] {
  try {
    const candidates = [
      path.join(__dirname, '../../src/data/loot_tables_default.json'),
      path.join(__dirname, '../renderer/loot_tables_default.json'),
      path.join(process.resourcesPath ?? '', 'loot_tables_default.json'),
    ]
    for (const p of candidates) {
      if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'))
    }
    log.warn('loot_tables_default.json not found in any candidate path')
    return []
  } catch (e) {
    log.error('Failed to load default loot tables:', e)
    return []
  }
}

// The bundled tables are versioned: every table or item added after the first
// set carries `added: N` (an item without one inherits its table's). The
// version of the bundle is the highest tag in it.
export function defaultTablesVersion(defaults: any[]): number {
  let v = 1
  for (const t of defaults) {
    v = Math.max(v, t.added ?? 1)
    for (const item of t.items ?? []) v = Math.max(v, item.added ?? 1)
  }
  return v
}

// Bundled items as a table stores them: an id, every field filled, no `added`.
function storedItems(items: any[], idPrefix: string) {
  return items.map((item: any, idx: number) => ({
    id: `${idPrefix}_${idx}`,
    name: item.name,
    description: item.description ?? '',
    quantity: item.quantity ?? '1',
    chance: item.chance ?? 100,
    price: item.price ?? '',
    weight: item.weight ?? '',
  }))
}

export function seedDefaultTables(campaignId: number): any[] {
  const defaults = loadDefaultLootTables()
  if (defaults.length === 0) return []

  const insert = db.prepare(`
    INSERT INTO loot_tables (campaign_id, name, description, category, items, is_default)
    VALUES (@campaign_id, @name, @description, @category, @items, 1)
  `)

  const results: any[] = []
  const tx = db.transaction(() => {
    for (const t of defaults) {
      const result = insert.run({
        campaign_id: campaignId,
        name: t.name,
        description: t.description ?? '',
        category: t.category ?? 'custom',
        items: JSON.stringify(storedItems(t.items ?? [], `default_${Date.now()}`)),
      })
      results.push(db.prepare('SELECT * FROM loot_tables WHERE id = ?').get(result.lastInsertRowid))
    }
    // A fresh set is already the whole bundle: nothing for the merge to add.
    db.prepare('UPDATE campaigns SET loot_defaults_version = ? WHERE id = ?')
      .run(defaultTablesVersion(defaults), campaignId)
  })
  tx()
  return results.map(r => ({ ...r, is_default: r.is_default === 1 }))
}

// Brings campaigns whose built-in tables predate the bundle up to date, once.
// campaigns.loot_defaults_version remembers how far each one has been brought:
// items tagged newer than that join the built-in table of the same name, and
// newer tables are created. Nothing already there is changed, and what's older
// than the campaign's version is never offered again, so the DM's edits stay
// and an item or table they deleted doesn't come back. A table they renamed
// misses out (it's matched by name), as does a table of theirs that happens to
// share a new table's name. A campaign with no built-in tables left gets
// nothing. With no id, every campaign that's behind.
export function mergeNewDefaultTables(campaignId?: number): void {
  const defaults = loadDefaultLootTables()
  if (defaults.length === 0) return
  const current = defaultTablesVersion(defaults)

  const behind = (campaignId == null
    ? db.prepare('SELECT id, loot_defaults_version AS v FROM campaigns WHERE loot_defaults_version < ?').all(current)
    : db.prepare('SELECT id, loot_defaults_version AS v FROM campaigns WHERE id = ? AND loot_defaults_version < ?').all(campaignId, current)
  ) as { id: number; v: number }[]
  if (behind.length === 0) return

  const tablesOf = db.prepare('SELECT id, name, items, is_default FROM loot_tables WHERE campaign_id = ?')
  const setItems = db.prepare(`UPDATE loot_tables SET items = ?, updated_at = datetime('now') WHERE id = ?`)
  const insert = db.prepare(`
    INSERT INTO loot_tables (campaign_id, name, description, category, items, is_default)
    VALUES (?, ?, ?, ?, ?, 1)
  `)
  const setVersion = db.prepare('UPDATE campaigns SET loot_defaults_version = ? WHERE id = ?')

  let newTables = 0, newItems = 0
  db.transaction(() => {
    for (const c of behind) {
      const rows = tablesOf.all(c.id) as { id: number; name: string; items: string; is_default: number }[]
      if (rows.some(r => r.is_default === 1)) {
        const byName = new Map(rows.map(r => [r.name.trim().toLowerCase(), r]))
        for (const t of defaults) {
          const tableAdded = t.added ?? 1
          const row = byName.get(String(t.name).trim().toLowerCase())
          if (!row) {
            if (tableAdded > c.v) {
              insert.run(c.id, t.name, t.description ?? '', t.category ?? 'custom',
                JSON.stringify(storedItems(t.items ?? [], `default_${Date.now()}`)))
              newTables++
            }
            continue
          }
          if (row.is_default !== 1) continue
          const fresh = (t.items ?? []).filter((i: any) => (i.added ?? tableAdded) > c.v)
          if (fresh.length === 0) continue
          let items: any[]
          try { items = JSON.parse(row.items) } catch { continue }
          if (!Array.isArray(items)) continue
          const have = new Set(items.map(i => String(i?.name ?? '').trim().toLowerCase()))
          const add = fresh.filter((i: any) => !have.has(String(i.name).trim().toLowerCase()))
          if (add.length === 0) continue
          setItems.run(JSON.stringify([...items, ...storedItems(add, `default_${Date.now()}_${row.id}`)]), row.id)
          newItems += add.length
        }
      }
      setVersion.run(current, c.id)
    }
  })()
  log.info(`Default loot tables: ${behind.length} campaign(s) brought to v${current} (+${newTables} tables, +${newItems} items)`)
}
