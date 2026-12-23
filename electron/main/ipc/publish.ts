// path: electron/main/ipc/publish.ts
// The player projection: per player, a bundle of only what they may see, plus
// the images it references. The portal push (portal.ts) ships these bundles;
// preview-as-player renders one here without sending anything, so what the DM
// previews is what the player gets.
//
// Pure projection logic lives in publishCore.ts (unit-testable). This file is
// the electron shell around it: DB reads and grant resolution.
//
// Handled: DM-only inline marks AND DM-only blocks, per-track/subtrack
// visibility, link scrubbing, mark whitelisting, always-strip fields, world map
// + POI + shape export with their own grants. Not yet: fog of war.
//
// The static site export (encrypted bundles in a folder, pushed to GitHub
// Pages) was removed on 2026-12-01; the portal replaced it.
import { app, ipcMain } from 'electron'
import path from 'path'
import log from 'electron-log'
import { db } from '../db'
import { bundleRulesFor, campaignRulings, type BundleRules, type Ruling } from './rules'
import {
  buildPlayerBundle,
  type WorldMapInput, type VisibleSets, type InventoryInput, type PublishModules,
} from './publishCore'

// ── Grant resolution ──────────────────────────────────────────────────────────

interface GrantIndex {
  party: Record<string, Set<number>>
  perPlayer: Map<number, Record<string, Set<number>>>
}

const emptyByType = (): Record<string, Set<number>> => ({
  article: new Set(), map: new Set(), poi: new Set(), shape: new Set(),
  layer: new Set(), shape_layer: new Set(),
})

function loadGrants(campaignId: number, playerIds: number[]): GrantIndex {
  const rows = db.prepare(
    'SELECT entity_type, entity_id, player_id FROM visibility_grants WHERE campaign_id = ?'
  ).all(campaignId) as { entity_type: string; entity_id: number; player_id: number | null }[]

  const party = emptyByType()
  const perPlayer = new Map<number, Record<string, Set<number>>>()
  for (const id of playerIds) perPlayer.set(id, emptyByType())

  for (const g of rows) {
    const bucket = g.player_id === null ? party : perPlayer.get(g.player_id)
    // An unknown entity_type is a row from a newer schema (or a hand-edited DB).
    // Skipping it is the safe direction: unknown means hidden.
    bucket?.[g.entity_type]?.add(g.entity_id)
  }
  return { party, perPlayer }
}

function visibleSetsFor(player: any, grants: GrantIndex, articleIds: Set<number>, owned: InventoryInput[] = []): VisibleSets {
  const mine = grants.perPlayer.get(player.id) ?? emptyByType()
  const union = (type: string) => new Set<number>([...grants.party[type], ...mine[type]])
  const sets: VisibleSets = {
    articles: union('article'),
    maps: union('map'),
    pois: union('poi'),
    shapes: union('shape'),
    // POI visit-layers and shape drawing-layers live in different tables with
    // overlapping ids, so they are granted under separate entity types.
    layers: union('layer'),
    partyArticles: new Set(grants.party.article),
  }
  // A player always sees their own character sheet.
  if (player.pc_article_id && articleIds.has(player.pc_article_id)) sets.articles.add(player.pc_article_id)
  // ...and the pages of items they hold.
  for (const item of owned) if (articleIds.has(item.article_id)) sets.articles.add(item.article_id)
  return sets
}

// Everything the DM has handed out in this campaign, per player.
function loadInventory(campaignId: number): Map<number, InventoryInput[]> {
  const rows = db.prepare(
    'SELECT player_id, article_id, quantity, attuned, note FROM inventory WHERE campaign_id = ?'
  ).all(campaignId) as (InventoryInput & { player_id: number })[]
  const byPlayer = new Map<number, InventoryInput[]>()
  for (const r of rows) {
    const list = byPlayer.get(r.player_id) ?? []
    list.push({ article_id: r.article_id, quantity: r.quantity, attuned: r.attuned, note: r.note })
    byPlayer.set(r.player_id, list)
  }
  return byPlayer
}

// Layers are gated differently on purpose, and the asymmetry is deliberate:
//
//   POI visit-layers are a record of what happened at a place on one visit —
//   possibly a visit this player's character wasn't at. They have never been
//   published, so they stay opt-in: no grant, no export.
//
//   Shape drawing-layers are cartography the DM was already publishing (the old
//   code shipped them whenever the layer was switched on in the DM's own view).
//   Making them opt-in would silently unpublish every border on a named layer,
//   so an ungranted drawing-layer simply doesn't vote and the per-shape audience
//   or its linked article decides. Grant one and it starts gating.
function shapeLayersFor(player: any, grants: GrantIndex): Set<number> {
  const mine = grants.perPlayer.get(player.id) ?? emptyByType()
  return new Set<number>([...grants.party.shape_layer, ...mine.shape_layer])
}

// Drawing-layer ids that anyone has granted — the ones the DM has made a
// decision about, and therefore the only ones allowed to veto a shape.
function gatedShapeLayers(campaignId: number): Set<number> {
  const rows = db.prepare(
    `SELECT DISTINCT entity_id FROM visibility_grants WHERE campaign_id = ? AND entity_type = 'shape_layer'`
  ).all(campaignId) as { entity_id: number }[]
  return new Set(rows.map(r => r.entity_id))
}

function filterShapesByLayer(shapes: any[] | undefined, gated: Set<number>, allowed: Set<number>) {
  return (shapes ?? []).filter(s =>
    s.layer_id == null || !gated.has(s.layer_id) || allowed.has(s.layer_id))
}

// ── DB reads ──────────────────────────────────────────────────────────────────

// World maps = campaign-owned maps (the hub map). Base-layer POIs (layer_id
// NULL) plus every visit-layer POI; which layers a given player may see is
// decided per player in buildPlayerBundle, never here.
function loadWorldMaps(campaignId: number): WorldMapInput[] {
  const maps = db.prepare(
    `SELECT id, name, image_path FROM maps WHERE campaign_id = ? AND image_path != '' ORDER BY sort_order`
  ).all(campaignId) as any[]
  return maps.map(m => ({
    ...m,
    pois: db.prepare('SELECT * FROM pois WHERE map_id = ?').all(m.id) as any[],
    // Every shape travels to the projector, which filters by layer grant. This
    // deliberately no longer reads `map_shape_layers.visible`: that column is
    // "is this layer switched on in the DM's own view right now", and letting it
    // decide meant decluttering your screen silently unpublished a border.
    shapes: db.prepare('SELECT * FROM map_shapes WHERE map_id = ?').all(m.id) as any[],
  }))
}

// ── Campaign modules ──────────────────────────────────────────────────────────

// The portal carries only what the DM can currently see in the app: a module
// that is off is left out of every bundle. Grants, builds and rulings stay in the
// database, so turning the module back on publishes exactly what was shared
// before. Same rule as src/modules/registry.ts: only an explicit `false` is off.
function publishModules(campaignId: number): PublishModules & { maps: boolean } {
  const row = db.prepare('SELECT modules FROM campaigns WHERE id = ?').get(campaignId) as { modules: string | null } | undefined
  let state: Record<string, unknown> = {}
  try { state = JSON.parse(row?.modules || '{}') ?? {} } catch { /* unreadable: everything on */ }
  const on = (id: string) => state[id] !== false
  return { maps: on('maps'), timeline: on('timeline'), rules: on('rules') }
}

// ── Projection for every player ───────────────────────────────────────────────

export interface ProjectedPlayer {
  player: any
  // `rules` is what the player app's builder needs: the ruleset, the party
  // level, and the non-SRD books' content (which only ever travel inside a bundle).
  // `rulings`: the DM's previous rulings (Game Rules), the same for everyone.
  bundle: ReturnType<typeof buildPlayerBundle> & { rules: BundleRules | null; rulings: Ruling[] }
  // Basename → absolute file for every image THIS player's bundle references.
  // Per player so the portal can serve each image only to players who have it.
  images: Map<string, string>
}

// One bundle per player. Shared by the portal push and preview-as-player, so
// the preview shows exactly what the player gets.
export function projectPlayers(campaignId: number, players: any[]): ProjectedPlayer[] {
  const articles = db.prepare('SELECT * FROM articles WHERE campaign_id = ?').all(campaignId) as any[]
  const articleIds = new Set<number>(articles.map(a => a.id))
  const grants = loadGrants(campaignId, players.map(p => p.id))
  const modules = publishModules(campaignId)
  const worldMaps = modules.maps ? loadWorldMaps(campaignId) : []
  const gated = gatedShapeLayers(campaignId)
  const inventory = loadInventory(campaignId)
  // The builder and the rulings belong to Game Rules, which is part of Rules &
  // Combat: with that off, players get neither (their builds stay on the server).
  const rules = modules.rules ? bundleRulesFor(campaignId) : null
  const rulings = modules.rules ? campaignRulings(campaignId) : []
  const userDataPath = app.getPath('userData')
  return players.map(player => {
    const owned = inventory.get(player.id) ?? []
    const visible = visibleSetsFor(player, grants, articleIds, owned)
    const allowed = shapeLayersFor(player, grants)
    const images = new Map<string, string>()
    const bundle = buildPlayerBundle(
      player, articles, visible, userDataPath, images,
      worldMaps.map(m => ({ ...m, shapes: filterShapesByLayer(m.shapes, gated, allowed) })),
      owned,
      modules,
    )
    // The campaign's rules, plus what the DM allows this player alone.
    const extra = Number(player.spellbook_extra) || 0
    return { player, bundle: { ...bundle, rules: rules && extra > 0 ? { ...rules, spellbookExtra: extra } : rules, rulings }, images }
  })
}

// The player web app this build of DM Forge ships with. Packaged: an
// extraResource; dev: dist-viewer built by `npm run build:viewer`.
export function viewerDistPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'player-viewer')
    : path.join(app.getAppPath(), 'dist-viewer')
}

export function registerPublishIPC() {
  // Preview-as-player: run the real projection for one player and hand the
  // bundle back, sending nothing. Same code path as the portal push, so what
  // the DM previews is what the player gets — that equivalence is the feature.
  ipcMain.handle('publish:preview', (_e, campaignId: number, playerId: number) => {
    try {
      const player = db.prepare('SELECT * FROM players WHERE id = ? AND campaign_id = ?')
        .get(playerId, campaignId) as any
      if (!player) return { success: false, error: 'Player not found' }

      // The same projection the portal push runs, for one player.
      const [{ bundle, images }] = projectPlayers(campaignId, [player])
      const count = (sql: string) => (db.prepare(sql).get(campaignId) as { n: number }).n
      return {
        success: true,
        bundle,
        // Absolute paths so the preview can render images straight off disk —
        // the portal serves its own copies under images/ instead.
        imagePaths: Object.fromEntries(images),
        totals: {
          articles: count('SELECT COUNT(*) AS n FROM articles WHERE campaign_id = ?'),
          maps: count(`SELECT COUNT(*) AS n FROM maps WHERE campaign_id = ? AND image_path != ''`),
        },
      }
    } catch (err: any) {
      log.error(`Player preview failed: ${err?.message ?? err}`)
      return { success: false, error: err?.message ?? String(err) }
    }
  })
}
