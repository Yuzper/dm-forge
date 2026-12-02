// path: electron/main/ipc/rules.ts
// A campaign's Game Rules and the rules context that travels with every player
// bundle.
//
// Spells: one list per edition (src/data/spells/dnd2014.json, dnd2024.json).
// Each campaign chooses its books, takes spells out and adds custom ones
// (campaigns.rule_books / removed_spells, custom_spells); shared/rules/
// campaignSpells.ts turns that into the campaign's spell list for DM Forge and
// for the push alike.
//
// Packs are the DM's private rules content (non-SRD subclasses, species, feats…),
// kept as JSON files in userData/rule-packs/ — outside the repo and the app.
// They, and the spell list, reach players only inside their own (logged-in, or
// encrypted) bundle; the player app itself ships only the SRD ruleset.
import { app, ipcMain, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import { randomUUID } from 'crypto'
import { db } from '../db'
import { parseJsonc } from '../jsonc'
import { starterPackText } from '../packStarter'
import spells2014 from '../../../src/data/spells/dnd2014.json'
import spells2024 from '../../../src/data/spells/dnd2024.json'
import {
  campaignPacks, customSpellId, sourcesOffFor, spellEdition,
  type CampaignRulesState, type SpellEdition,
} from '../../../shared/rules/campaignSpells'
import type { PackDef, SpellDef } from '../../../shared/rules/types'

export const packsDir = () => path.join(app.getPath('userData'), 'rule-packs')

// The packs folder, created if need be, with the schema copied next to the
// packs so an editor can autocomplete them.
function preparePacksDir(): string {
  const dir = packsDir()
  fs.mkdirSync(dir, { recursive: true })
  const schemaSrc = app.isPackaged
    ? path.join(process.resourcesPath, 'pack.schema.json')
    : path.join(app.getAppPath(), 'rulesets', 'schema', 'pack.schema.json')
  try { if (fs.existsSync(schemaSrc)) fs.copyFileSync(schemaSrc, path.join(dir, 'pack.schema.json')) } catch { /* optional */ }
  return dir
}

const DATASETS: Record<SpellEdition, PackDef> = {
  '2014': spells2014 as unknown as PackDef,
  '2024': spells2024 as unknown as PackDef,
}

export interface PackFile { file: string; id?: string; name?: string; error?: string }

// Every *.json in the packs folder except the schema. Packs may hold // and
// /* */ comments (the starter has a commented-out example). A file that doesn't
// parse is reported, not thrown: one broken pack mustn't stop a push.
export function readPacks(): { packs: any[]; files: PackFile[] } {
  const dir = packsDir()
  const packs: any[] = []
  const files: PackFile[] = []
  if (!fs.existsSync(dir)) return { packs, files }
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name === 'pack.schema.json') continue
    try {
      const pack = parseJsonc(fs.readFileSync(path.join(dir, name), 'utf8')) as any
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

const stringList = (json: string | null | undefined): string[] => {
  try {
    const v = JSON.parse(json || '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

// What the campaign's Game Rules say: books on (null = never chosen, all on),
// spells taken out, custom spells.
export function campaignRulesState(campaignId: number): CampaignRulesState {
  const c = db.prepare('SELECT rule_books, removed_spells FROM campaigns WHERE id = ?').get(campaignId) as
    { rule_books: string | null; removed_spells: string | null } | undefined
  const customSpells = (db.prepare('SELECT spell FROM custom_spells WHERE campaign_id = ? ORDER BY spell_id').all(campaignId) as { spell: string }[])
    .flatMap(r => { try { return [JSON.parse(r.spell) as SpellDef] } catch { return [] } })
  return {
    booksOn: c?.rule_books == null ? null : stringList(c.rule_books),
    removedSpells: stringList(c?.removed_spells),
    customSpells,
  }
}

// Previous rulings: the calls the DM has made at the table (Game Rules page),
// stored on the campaign row (campaigns.rulings) in the order they were added.
// Every player's bundle carries the whole list (publish.ts projectPlayers);
// the portal shows it under Rulings.
export interface Ruling { id: string; text: string; at: string }
const MAX_RULINGS = 500

function cleanRulings(v: unknown): Ruling[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const out: Ruling[] = []
  for (const r of v.slice(0, MAX_RULINGS)) {
    const text = typeof r?.text === 'string' ? r.text.trim().slice(0, 2000) : ''
    if (!text) continue
    let id = typeof r?.id === 'string' && r.id.length <= 64 ? r.id : ''
    if (!id || seen.has(id)) id = randomUUID()
    seen.add(id)
    const at = typeof r?.at === 'string' && !Number.isNaN(Date.parse(r.at)) ? r.at : new Date().toISOString()
    out.push({ id, text, at })
  }
  return out
}

export function campaignRulings(campaignId: number): Ruling[] {
  const c = db.prepare('SELECT rulings FROM campaigns WHERE id = ?').get(campaignId) as { rulings: string | null } | undefined
  try { return cleanRulings(JSON.parse(c?.rulings || '[]')) } catch { return [] }
}

export interface BundleRules {
  ruleset: string | null
  partyLevel: number | null
  packs: any[]
  sourcesOff: string[]
  removedSpells: string[]
  // Per player (filled in by projectPlayers): extra wizard spellbook places.
  spellbookExtra?: number
}

// The campaign's spell list and packs travel whole; the books that are off and
// the spells taken out are left out by the engine on the player's side, so a
// build that used one can still say why it's gone.
export function bundleRulesFor(campaignId: number): BundleRules | null {
  const c = db.prepare('SELECT system FROM campaigns WHERE id = ?').get(campaignId) as { system: string } | undefined
  const ruleset = rulesetFor(c?.system)
  if (!ruleset) return null
  const state = campaignRulesState(campaignId)
  const packs = campaignPacks(DATASETS[spellEdition(c?.system)], state, readPacks().packs)
  return {
    ruleset,
    partyLevel: partyLevelFor(campaignId),
    packs,
    sourcesOff: sourcesOffFor(packs, state.booksOn),
    removedSpells: state.removedSpells,
  }
}

// A custom spell as the DM typed it, made safe to store.
function cleanCustomSpell(s: any, id: string): SpellDef {
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const level = Math.min(9, Math.max(0, Math.floor(Number(s?.level) || 0)))
  const out: SpellDef = {
    id, name: str(s?.name, 80) || 'Unnamed spell', level, school: str(s?.school, 40),
    castingTime: str(s?.castingTime, 200), range: str(s?.range, 200), components: str(s?.components, 300),
    duration: str(s?.duration, 200), ritual: !!s?.ritual, concentration: !!s?.concentration,
    desc: str(s?.desc, 20000),
    classes: Array.isArray(s?.classes) ? s.classes.filter((c: unknown): c is string => typeof c === 'string' && /^[a-z0-9-]+:[a-z0-9-]+$/.test(c)).slice(0, 20) : [],
  }
  const hl = str(s?.higherLevels, 5000)
  if (hl) out.higherLevels = hl
  return out
}

export function registerRulesIPC() {
  ipcMain.handle('rules:get-packs', (_e, campaignId?: number) => {
    const { packs, files } = readPacks()
    let ruleset: string | null = null, partyLevel: number | null = null, partyLevelSet = false
    let edition: SpellEdition = '2014'
    let state: CampaignRulesState = { booksOn: null, removedSpells: [], customSpells: [] }
    let builds: { player: string; build: string }[] = []
    if (campaignId != null) {
      const c = db.prepare('SELECT system, party_level FROM campaigns WHERE id = ?').get(campaignId) as any
      ruleset = rulesetFor(c?.system)
      edition = spellEdition(c?.system)
      partyLevelSet = !!c?.party_level
      partyLevel = partyLevelFor(campaignId)
      state = campaignRulesState(campaignId)
      // The players' builds, so Game Rules can say who uses what.
      builds = db.prepare(`
        SELECT COALESCE(NULLIF(p.display_name, ''), p.username) AS player, b.build
        FROM players p JOIN player_builds b ON b.player_id = p.id
        WHERE p.campaign_id = ?
      `).all(campaignId) as { player: string; build: string }[]
    }
    // The spell list itself isn't sent: the window has the same datasets.
    return { dir: packsDir(), files, packs, ruleset, edition, partyLevel, partyLevelSet, state, builds }
  })

  // Game Rules ── books on (null = all on, as before Game Rules existed).
  ipcMain.handle('rules:set-books', (_e, campaignId: number, ids: string[] | null) => {
    const clean = ids == null ? null : [...new Set(ids.filter(x => typeof x === 'string' && x.length <= 40))].sort()
    db.prepare('UPDATE campaigns SET rule_books = ? WHERE id = ?').run(clean == null ? null : JSON.stringify(clean), campaignId)
    return campaignRulesState(campaignId)
  })

  // Take a spell out of the campaign's list, or put it back.
  ipcMain.handle('rules:set-spell-removed', (_e, campaignId: number, spellId: string, removed: boolean) => {
    const now = new Set(campaignRulesState(campaignId).removedSpells)
    if (removed) now.add(String(spellId)); else now.delete(String(spellId))
    db.prepare('UPDATE campaigns SET removed_spells = ? WHERE id = ?').run(now.size ? JSON.stringify([...now].sort()) : null, campaignId)
    return campaignRulesState(campaignId)
  })

  // Add or edit a custom spell. A spell without an id (or with one this
  // campaign doesn't have) is new and gets "custom:<name>".
  ipcMain.handle('rules:save-custom-spell', (_e, campaignId: number, spell: any) => {
    const existing = new Set((db.prepare('SELECT spell_id FROM custom_spells WHERE campaign_id = ?').all(campaignId) as { spell_id: string }[]).map(r => r.spell_id))
    const id = typeof spell?.id === 'string' && existing.has(spell.id) ? spell.id : customSpellId(String(spell?.name ?? ''), existing)
    const clean = cleanCustomSpell(spell, id)
    db.prepare(`
      INSERT INTO custom_spells (campaign_id, spell_id, spell, updated_at) VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(campaign_id, spell_id) DO UPDATE SET spell = excluded.spell, updated_at = excluded.updated_at
    `).run(campaignId, id, JSON.stringify(clean))
    return { spell: clean, state: campaignRulesState(campaignId) }
  })

  ipcMain.handle('rules:delete-custom-spell', (_e, campaignId: number, spellId: string) => {
    db.prepare('DELETE FROM custom_spells WHERE campaign_id = ? AND spell_id = ?').run(campaignId, spellId)
    const removed = campaignRulesState(campaignId).removedSpells.filter(id => id !== spellId)
    db.prepare('UPDATE campaigns SET removed_spells = ? WHERE id = ?').run(removed.length ? JSON.stringify(removed) : null, campaignId)
    return campaignRulesState(campaignId)
  })

  // Previous rulings: the page saves the whole list on every change.
  ipcMain.handle('rules:get-rulings', (_e, campaignId: number) => campaignRulings(campaignId))
  ipcMain.handle('rules:set-rulings', (_e, campaignId: number, rulings: unknown) => {
    const clean = cleanRulings(rulings)
    db.prepare('UPDATE campaigns SET rulings = ? WHERE id = ?').run(clean.length ? JSON.stringify(clean) : null, campaignId)
    return clean
  })

  // Opens the packs folder, creating it (and the schema next to the packs, for
  // editor autocomplete) the first time.
  ipcMain.handle('rules:open-packs-folder', async () => shell.openPath(preparePacksDir()))

  // "New pack": a starter file the DM fills in, shown selected in the folder.
  // Its entries are all commented-out examples (electron/main/packStarter.ts),
  // so nothing reaches players until the DM writes some; its book starts off in
  // every campaign that has chosen its books.
  ipcMain.handle('rules:new-pack', () => {
    const dir = preparePacksDir()
    const taken = new Set(readPacks().files.map(f => f.id).filter(Boolean))
    let n = 1
    const stem = () => (n === 1 ? 'my-pack' : `my-pack-${n}`)
    while (taken.has(stem()) || fs.existsSync(path.join(dir, `${stem()}.json`))) n++
    const id = stem()
    const name = n === 1 ? 'My pack' : `My pack ${n}`
    const file = path.join(dir, `${id}.json`)
    fs.writeFileSync(file, starterPackText(id, name, id.toUpperCase()), { flag: 'wx' })
    shell.showItemInFolder(file)
    return { file: `${id}.json`, id, name }
  })

  ipcMain.handle('rules:set-party-level', (_e, campaignId: number, level: number | null) => {
    const v = level == null ? null : Math.min(20, Math.max(1, Math.floor(level)))
    db.prepare('UPDATE campaigns SET party_level = ? WHERE id = ?').run(v, campaignId)
    return partyLevelFor(campaignId)
  })

  // The build of whichever player has this article as their character.
  ipcMain.handle('players:build-for-article', (_e, articleId: number) => {
    return db.prepare(`
      SELECT p.id AS player_id, p.campaign_id, p.display_name, p.username, p.spellbook_extra, b.build, b.version, b.updated_at,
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

  // Extra spellbook places for a wizard: spells the DM lets them copy in from
  // scrolls or other books, on top of 6 + 2 per level. Reaches the player's
  // builder with the next push.
  ipcMain.handle('players:set-spellbook-extra', (_e, playerId: number, extra: number) => {
    const v = Math.min(99, Math.max(0, Math.floor(Number(extra) || 0)))
    db.prepare('UPDATE players SET spellbook_extra = ? WHERE id = ?').run(v, playerId)
    return v
  })
}
