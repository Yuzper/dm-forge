// path: electron/main/ipc/rules.ts
// Rule packs and the rules context that travels with every player bundle.
//
// Packs are the DM's private rules content (non-SRD subclasses, species, feats…),
// kept as JSON files in userData/rule-packs/ — outside the repo and the app, so
// nothing from the DM's books is ever published. They reach players only inside
// their own (logged-in, or encrypted) bundle. The SRD ruleset itself ships in the
// player app; packs are checked by the same engine on both sides.
import { app, ipcMain, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import { db } from '../db'

export const packsDir = () => path.join(app.getPath('userData'), 'rule-packs')

export interface PackFile { file: string; id?: string; name?: string; error?: string }

// Every *.json in the packs folder except the schema. A file that doesn't parse
// is reported, not thrown: one broken pack mustn't stop a push.
export function readPacks(): { packs: any[]; files: PackFile[] } {
  const dir = packsDir()
  const packs: any[] = []
  const files: PackFile[] = []
  if (!fs.existsSync(dir)) return { packs, files }
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name === 'pack.schema.json') continue
    try {
      const pack = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
      if (!pack || typeof pack !== 'object' || typeof pack.id !== 'string') throw new Error('not a pack (no "id")')
      delete pack.$schema
      packs.push(pack)
      files.push({ file: name, id: pack.id, name: pack.name })
    } catch (err: any) {
      files.push({ file: name, error: err?.message ?? String(err) })
    }
  }
  return { packs, files }
}

// The campaign's system → the ruleset the builder uses. Only 2014 exists yet.
export function rulesetFor(system: string | null | undefined): string | null {
  const s = (system ?? '').trim()
  return s === 'D&D 5e 2014' || s === 'D&D 5e' ? 'dnd2014' : null
}

// The party level the DM set, or — until they set one — the highest level on
// any player-character stat block (the same total the encounter balancer uses).
export function partyLevelFor(campaignId: number): number | null {
  const c = db.prepare('SELECT party_level FROM campaigns WHERE id = ?').get(campaignId) as { party_level: number | null } | undefined
  if (c?.party_level) return c.party_level
  const rows = db.prepare(`SELECT statblock FROM articles WHERE campaign_id = ? AND article_type = 'playerCharacter'`).all(campaignId) as { statblock: string }[]
  let best = 0
  for (const r of rows) {
    try {
      const sb = JSON.parse(r.statblock || '{}')
      const sum = (sb.classLevels ?? []).reduce((n: number, x: any) => n + (Number(x?.level) || 0), 0)
      best = Math.max(best, sum || Number(sb.level) || 0)
    } catch { /* no stat block */ }
  }
  return best || null
}

export interface BundleRules {
  ruleset: string | null
  partyLevel: number | null
  packs: any[]
}

export function bundleRulesFor(campaignId: number): BundleRules | null {
  const c = db.prepare('SELECT system FROM campaigns WHERE id = ?').get(campaignId) as { system: string } | undefined
  const ruleset = rulesetFor(c?.system)
  if (!ruleset) return null
  return {
    ruleset,
    partyLevel: partyLevelFor(campaignId),
    packs: readPacks().packs.filter(p => p.extends === ruleset),
  }
}

export function registerRulesIPC() {
  ipcMain.handle('rules:get-packs', (_e, campaignId?: number) => {
    const { packs, files } = readPacks()
    let ruleset: string | null = null, partyLevel: number | null = null, partyLevelSet = false
    if (campaignId != null) {
      const c = db.prepare('SELECT system, party_level FROM campaigns WHERE id = ?').get(campaignId) as any
      ruleset = rulesetFor(c?.system)
      partyLevelSet = !!c?.party_level
      partyLevel = partyLevelFor(campaignId)
    }
    return { dir: packsDir(), files, packs, ruleset, partyLevel, partyLevelSet }
  })

  // Opens the packs folder, creating it (and the schema next to the packs, for
  // editor autocomplete) the first time.
  ipcMain.handle('rules:open-packs-folder', async () => {
    const dir = packsDir()
    fs.mkdirSync(dir, { recursive: true })
    const schemaSrc = app.isPackaged
      ? path.join(process.resourcesPath, 'pack.schema.json')
      : path.join(app.getAppPath(), 'rulesets', 'schema', 'pack.schema.json')
    const schemaDst = path.join(dir, 'pack.schema.json')
    try { if (fs.existsSync(schemaSrc)) fs.copyFileSync(schemaSrc, schemaDst) } catch { /* optional */ }
    return shell.openPath(dir)
  })

  ipcMain.handle('rules:set-party-level', (_e, campaignId: number, level: number | null) => {
    const v = level == null ? null : Math.min(20, Math.max(1, Math.floor(level)))
    db.prepare('UPDATE campaigns SET party_level = ? WHERE id = ?').run(v, campaignId)
    return partyLevelFor(campaignId)
  })

  // The build of whichever player has this article as their character.
  ipcMain.handle('players:build-for-article', (_e, articleId: number) => {
    return db.prepare(`
      SELECT p.id AS player_id, p.campaign_id, p.display_name, p.username, b.build, b.version, b.updated_at,
             b.pulled_at, b.comments, b.reviewed_build, b.reviewed_version
      FROM players p JOIN player_builds b ON b.player_id = p.id
      WHERE p.pc_article_id = ?
    `).get(articleId) ?? null
  })

  // "I've looked at this": remembers the build as it is now, so the next
  // changes show up as changes since this review.
  ipcMain.handle('players:mark-build-reviewed', (_e, playerId: number) => {
    db.prepare('UPDATE player_builds SET reviewed_build = build, reviewed_version = version WHERE player_id = ?').run(playerId)
  })
}
