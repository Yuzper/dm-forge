// path: src/store/shared.ts
// Campaign-wide state: one copy for the whole app, regardless of how many panes
// are open. A pane is a *view* into a campaign, so everything that describes the
// campaign itself — its sessions, arcs, article index, players, sound boards —
// plus every global UI preference lives here.
//
// The dividing line with pane.ts: if two panes showing different things would
// still agree on a value, it belongs here.
import { createStore } from 'zustand/vanilla'
import type { Campaign, Session, Arc, ArticleSummary, GameMap, MapShape, MapShapeLayer, MapWall, POI, VTTTableStatus,
  Player, VisibilityGrant, VisibilityEntityType, Grantee, CreatePlayerInput, SoundBoard } from '../types'
import { getTrackTags } from '../../shared/tracks'
import type { CastPOI, CastShape, CastViewport, MapGrid, TableCalibration } from '../vtt/protocol'
import { DEFAULT_CALIBRATION } from '../vtt/protocol'
import { sendCast } from '../vtt/castChannel'
import { calibrationMessage, parseMapGrid, projectFog, projectPOI, projectShapes, sceneMessage, viewportMessage } from '../vtt/castProjection'
import { loadGridPrefs, saveGridPrefs } from '../vtt/calibration'
import { parseStoredGrid, serializeStoredGrid, type GridSource, type StoredMapGrid } from '../utils/mapGrid'
import { castDefaults } from '../utils/castDefaults'
import { STARTER_MONSTERS as MONSTERS_2014 } from '../data/starter_monsters_2014'
import { STARTER_MONSTERS as MONSTERS_2024 } from '../data/starter_monsters_2024'
import {
  applyAppearance, loadAppearance, saveAppearance, DEFAULT_APPEARANCE,
  clearCampaignAppearance,
} from '../constants/themes'
import type { Appearance } from '../constants/themes'
import { forEachPane, setActivePaneId, ALL_PANE_IDS, type PaneId } from './paneRegistry'
import { sameLocation, type Location } from './location'
import { saveWorkspace, loadWorkspace, clampRatio, savePins, loadPins } from './workspacePersist'

const RECENT_ACCENTS_KEY = 'dmforge:recent-accents'

// The backdrop texture is part of a campaign's look, stored beside it the same
// way: per campaign, falling back to the app-wide one (the old single key) for
// a campaign that has never changed it.
export type Backdrop = 'none' | 'parchment' | 'vignette' | 'stone' | 'wood' | 'carved-d20' | 'carved-book'
const BACKDROPS: Backdrop[] = ['none', 'parchment', 'vignette', 'stone', 'wood', 'carved-d20', 'carved-book']
const BACKDROP_KEY = 'bgStyle'
const backdropKey = (campaignId: number) => `${BACKDROP_KEY}:campaign:${campaignId}`
function loadBackdrop(campaignId: number | null | undefined): Backdrop {
  const read = (k: string) => { const v = localStorage.getItem(k) as Backdrop | null; return v && BACKDROPS.includes(v) ? v : null }
  try { return (campaignId ? read(backdropKey(campaignId)) : null) ?? read(BACKDROP_KEY) ?? 'none' } catch { return 'none' }
}
function saveBackdrop(style: Backdrop, campaignId: number | null | undefined) {
  try { localStorage.setItem(campaignId ? backdropKey(campaignId) : BACKDROP_KEY, style) } catch { /* private mode */ }
}

// Before any campaign is open, the campaign list wears the look and backdrop of
// the campaign you last had open, so starting the app looks the same as coming
// back to the list from a campaign (which keeps that campaign's look). With none
// remembered, or one never changed, that falls back to the app-wide look.
const LAST_CAMPAIGN_KEY = 'dmforge:last-campaign'
export function loadLastCampaignId(): number | null {
  try { const n = Number(localStorage.getItem(LAST_CAMPAIGN_KEY)); return Number.isInteger(n) && n > 0 ? n : null } catch { return null }
}
function saveLastCampaignId(id: number | null) {
  try {
    if (id) localStorage.setItem(LAST_CAMPAIGN_KEY, String(id))
    else localStorage.removeItem(LAST_CAMPAIGN_KEY)
  } catch { /* private mode */ }
}

// Grid writes waiting out their debounce, by map id. Flushed if the window is
// closing, so a nudge made in the last moment is not lost with it.
const GRID_SAVE_DELAY_MS = 350
const gridSaveTimers = new Map<number, { json: string | null; timer: ReturnType<typeof setTimeout> }>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    for (const [mapId, { json, timer }] of gridSaveTimers) {
      clearTimeout(timer)
      void window.api.updateMap(mapId, { grid: json })
    }
    gridSaveTimers.clear()
  })
}

/**
 * Push the current scene to the table again.
 *
 * Five separate controls change what the table should be showing -- the point
 * toggle, the grid, the fog switch, placing the party, opening a door -- and
 * each has to rebuild the whole scene message. Spelled out at every call site
 * they drifted immediately; one of them forgot the fog.
 */
function resendScene(get: () => SharedSlice): void {
  const s = get()
  if (s.castMapId == null || !s.castImage) return
  sendCast(sceneMessage({
    mapId: s.castMapId,
    imageUrl: s.castImage.url,
    ...(s.castImage.animationUrl ? { animationUrl: s.castImage.animationUrl } : {}),
    natural: s.castImage.natural,
    grid: s.castGrid,
    pois: s.castShowPois ? s.castPois : [],
    shapes: s.castShowPois ? s.castShapes : [],
    fog: s.castShowFog ? projectFog(s.castWalls, s.castViewers) : null,
  }))
}

/** Read an image's natural size; the table needs it to lay out before load. */
function measureImage(url: string): Promise<{ w: number; h: number }> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve({ w: 0, h: 0 })
    img.src = url
  })
}

function getStarterMonsters(system: string) {
  if (system === 'D&D 5e 2014') return MONSTERS_2014
  if (system === 'D&D 5e 2024') return MONSTERS_2024
  return []
}

export interface StatBlockOverlayEntry {
  id: string                    // dedup key: `${articleId}:${nameOverride ?? ''}`
  articleId: number
  statblockOverride?: string    // variant statblock JSON, if any
  nameOverride?: string         // variant name, if any
}

export interface SharedSlice {
  // Campaigns
  campaigns: Campaign[]
  currentCampaign: Campaign | null
  loadCampaigns: () => Promise<void>
  selectCampaign: (c: Campaign) => void
  createCampaign: (data: { name: string; description: string; system: string; modules?: string | null }, seedMonsters?: boolean) => Promise<void>
  updateCampaign: (id: number, data: Partial<Campaign>) => Promise<void>
  deleteCampaign: (id: number) => Promise<void>

  // Sessions
  sessions: Session[]
  drafts: Session[]
  loadSessions: (campaignId: number) => Promise<void>
  createSession: (data: { name: string; session_number: number; session_sub?: string; arc_id?: number | null; date?: string; is_draft?: number }) => Promise<void>
  deleteSession: (id: number) => Promise<void>
  updateSession: (id: number, data: Partial<Session>) => Promise<void>
  patchSessionInMemory: (id: number, data: Partial<Session>) => void
  promoteSession: (id: number) => Promise<void>
  reorderDrafts: (orders: { id: number; sort_order: number }[]) => Promise<void>

  // Arcs
  arcs: Arc[]
  lastUsedArcId: Record<number, number>
  loadArcs: (campaignId: number) => Promise<void>
  createArc: (data: { name: string; color?: string }) => Promise<void>
  updateArc: (id: number, data: { name?: string; color?: string }) => Promise<void>
  deleteArc: (id: number) => Promise<void>
  reorderArcs: (orders: { id: number; sort_order: number }[]) => Promise<void>
  setLastUsedArcId: (campaignId: number, arcId: number) => void

  // The unfiltered article index. The *filtered* list is view state and lives on
  // the pane; this one backs wiki-link autocomplete and item hover cards, which
  // must be able to reference any article regardless of a pane's filter.
  allArticles: ArticleSummary[]
  loadAllArticles: () => Promise<void>
  getArticleBacklinks: (title: string) => Promise<ArticleSummary[]>

  // Players & visibility
  players: Player[]
  grants: VisibilityGrant[]
  loadPlayers: () => Promise<void>
  loadGrants: () => Promise<void>
  createPlayer: (data: Omit<CreatePlayerInput, 'campaign_id'>) => Promise<void>
  updatePlayer: (id: number, data: Partial<CreatePlayerInput>) => Promise<void>
  deletePlayer: (id: number) => Promise<void>
  setEntityAudience: (entityType: VisibilityEntityType, entityId: number, grantees: Grantee[]) => Promise<void>

  // A world-map pin another surface wants centred (the sidebar's party card).
  // The map clears it once answered, so a hub opened later doesn't jump to it.
  worldMapFocusRequest: { poiId: number; nonce: number } | null
  requestWorldMapFocus: (poiId: number | null) => void
  // ── The table (VTT) screen ────────────────────────────────────────────────
  // All of it lives here rather than in the panel, because a map can be cast
  // from the map itself (the Cast button beside Contents on the world map,
  // session maps and wiki maps) with the panel never opened. The panel is one
  // view of this state, not its owner.
  tableCastOpen: boolean
  setTableCastOpen: (v: boolean) => void

  tableStatus: VTTTableStatus
  setTableStatus: (s: VTTTableStatus) => void

  /** The map currently on the table, or null when it is blank. */
  castMapId: number | null
  castMapName: string
  castImage: { url: string; animationUrl?: string; natural: { w: number; h: number } } | null
  castGrid: MapGrid | null
  /** Where the cast map's grid came from, for the Table panel's readout. DM-side only. */
  castGridSource: GridSource | null
  castViewport: CastViewport
  tableCalibration: TableCalibration

  /**
   * The points visible on the DM's canvas when this map was cast, already
   * redacted. Held even while `castShowPois` is off, so flipping the toggle is
   * instant and does not need a re-cast — but only what is sent crosses to the
   * table, and with the toggle off nothing is.
   */
  castPois: CastPOI[]
  /** Regions from the drawing layers that were on at cast time. */
  castShapes: CastShape[]
  /** DM's switch: do the players see the points and regions at all? */
  castShowPois: boolean
  setCastShowPois: (v: boolean) => void

  /**
   * Walls belong to the map row, so the article's map and every session that
   * attaches it are looking at the same rows. Each mutation bumps the map's
   * revision so any other mounted view of it (a split pane, a second tab)
   * refetches instead of showing a stale copy and overwriting it.
   */
  wallRevision: Record<number, number>
  bumpWalls: (mapId: number) => number

  // -- Fog of war ------------------------------------------------------------
  // Walls are kept DM-side and never sent; only the lit polygons cross to the
  // table (see projectFog). Door state lives on this snapshot so opening one
  // mid-scene reveals the corridor without a re-cast.
  castWalls: MapWall[]
  /** Where the party is standing, percent space. No viewers, no fog. */
  castViewers: { x: number; y: number }[]
  castShowFog: boolean
  setCastShowFog: (v: boolean) => void
  addCastViewer: (point: { x: number; y: number }) => void
  /** Drag an already-placed party marker. */
  moveCastViewer: (index: number, point: { x: number; y: number }) => void
  removeCastViewer: (index: number) => void
  clearCastViewers: () => void
  /** Open or shut an imported door, live, and persist it to the map. */
  toggleCastDoor: (wallId: number) => Promise<void>

  /**
   * Put a map on the table, opening the table window if it is closed.
   * `visible` is what the canvas is actually showing — the enabled layers and
   * visits — with the ids of any ghosted (dimmed) ones.
   */
  castMap: (map: GameMap, visible?: {
    pois: POI[]
    ghostIds?: number[]
    shapes?: MapShape[]
    shapeLayers?: MapShapeLayer[]
    walls?: MapWall[]
  }) => Promise<void>
  blankTable: () => void
  /** Live grid edits from the panel. Persisting to the map row is the caller's. */
  setCastGrid: (g: MapGrid | null) => void

  /**
   * Battle-grid edits made this run, as `maps.grid` JSON by map id (null =
   * cleared). A map row is held by whichever surface loaded it -- the world
   * map, a wiki article, a session, the table panel -- so an edit made in one
   * is read through here by the others until they next refetch the row.
   */
  mapGrids: Record<number, string | null>
  /**
   * Set a map's grid: live on every canvas showing it and on the table if it is
   * the cast map, then saved to the row a moment later so a drag or a held
   * arrow key is one write, not fifty.
   */
  saveMapGrid: (mapId: number, grid: StoredMapGrid | null) => void
  setCastViewport: (v: CastViewport) => void
  setTableCalibration: (patch: Partial<TableCalibration>) => void

  // Soundboard — the widget persists across the campaign, not per pane.
  soundboardOpen: boolean
  setSoundboardOpen: (v: boolean) => void
  soundboardMinimized: boolean
  setSoundboardMinimized: (v: boolean) => void
  // A sound link in some note was clicked: the widget plays that library sound.
  // Consumed (set back to null) by the widget, which may have to mount first.
  soundLinkRequest: { soundId: number; nonce: number } | null
  requestSoundLink: (soundId: number) => void
  clearSoundLinkRequest: () => void
  soundBoards: SoundBoard[]
  soundsVersion: number
  bumpSoundsVersion: () => void
  loadSoundBoards: (campaignId: number) => Promise<void>
  createSoundBoard: (name: string) => Promise<SoundBoard | null>
  updateSoundBoard: (id: number, data: Partial<SoundBoard>) => Promise<void>
  deleteSoundBoard: (id: number) => Promise<void>

  // Stat block overlays float above everything, so they are app-level.
  statBlockOverlays: StatBlockOverlayEntry[]
  openStatBlockOverlay: (articleId: number, overrides?: { statblock?: string; name?: string }) => void
  closeStatBlockOverlay: (id: string) => void

  // UI preferences
  bgStyle: Backdrop
  setBgStyle: (s: Backdrop) => void

  /** Base surface family, accent colour, text palette, fonts and page look. */
  appearance: Appearance
  setAppearance: (patch: Partial<Appearance>) => void
  /** Back to gold-on-parchment: appearance and backdrop texture, not hints. */
  resetAppearance: () => void
  /** Bumped on every appearance change so colour reads taken during render refresh. */
  themeVersion: number
  /** Accents you've moved away from, most recent first, for quick undo-by-eye. */
  recentAccents: string[]

  /** Which tab the Settings dialog is showing, or null when it's closed. */
  settingsTab: 'appearance' | 'maps' | 'keyboard' | 'data' | 'help' | null
  setSettingsTab: (tab: 'appearance' | 'maps' | 'keyboard' | 'data' | 'help' | null) => void
  showHints: boolean
  setShowHints: (v: boolean) => void
  dismissedHints: string[]
  dismissHint: (key: string) => void

  searchOpen: boolean
  setSearchOpen: (v: boolean) => void

  // The sidebar's pinned list: places you chose to keep, in the order you
  // pinned them. Distinct from per-tab back/forward (that is navigation) and
  // from what a "recent" trail used to do here — this one is curated, so it is
  // persisted per campaign rather than rebuilt from wherever you have been.
  // Unbounded on purpose: a favourites list you have to prune isn't one.
  pinnedLocations: Location[]
  isPinned: (loc: Location) => boolean
  togglePin: (loc: Location) => void
  /** Adopt a whole new pin order — the sidebar's drag-to-reorder. */
  reorderPins: (next: Location[]) => void

  // Display names for locations whose label lives outside the campaign caches —
  // a web, a DM notes page. Without these, two web tabs both read "Webs" and
  // are indistinguishable.
  //
  // Filled authoritatively on campaign select, then kept current by the pages
  // themselves: they already hold these lists, so they publish on change rather
  // than every mutation site having to remember to invalidate a cache.
  locationNames: { relations: Record<number, string>; 'dm-notes': Record<number, string> }
  publishLocationNames: (kind: 'relations' | 'dm-notes', entries: Record<number, string>) => void
  loadLocationNames: (campaignId: number) => Promise<void>

  // Pane layout. The pane *stores* live in the registry (they aren't
  // serialisable); this is just which panes exist, which has focus, and where
  // the splitter sits. Capped at two by the UI, though nothing here assumes it.
  paneIds: PaneId[]
  activePaneId: PaneId
  splitRatio: number
  /** Open a second pane. With no `seed` it starts at the campaign hub. */
  splitPane: (seed?: Location) => void
  closePane: (id: PaneId) => void
  focusPane: (id: PaneId) => void
  setSplitRatio: (n: number) => void
  /** Seed location for a pane that is about to mount, consumed once. */
  paneSeed: Partial<Record<PaneId, Location>>
  consumePaneSeed: (id: PaneId) => Location | null
  persistWorkspace: () => void
}

export const sharedStore = createStore<SharedSlice>()((set, get) => ({

  // ── Campaigns ───────────────────────────────────────────────────────────────

  campaigns: [],
  currentCampaign: null,

  loadCampaigns: async () => {
    const campaigns = await window.api.getCampaigns()
    set({ campaigns })
  },

  selectCampaign: (campaign) => {
    // Each campaign remembers its own pane layout, not just its tabs.
    const saved = loadWorkspace(campaign.id)
    const paneIds = saved?.paneIds ?? ['p0']
    const activePaneId = saved?.activePaneId ?? 'p0'
    setActivePaneId(activePaneId)
    // Every campaign wears its own look and backdrop; one never changed shows
    // the app-wide look until its first edit (see themes.ts, Storage).
    saveLastCampaignId(campaign.id)
    const appearance = loadAppearance(campaign.id)
    applyAppearance(appearance)
    set(s => ({
      appearance,
      bgStyle: loadBackdrop(campaign.id),
      themeVersion: s.themeVersion + 1,
    }))
    set({
      currentCampaign: campaign,
      sessions: [], drafts: [],
      arcs: [],
      allArticles: [],
      players: [], grants: [], soundBoards: [],
      // Each campaign keeps its own pinned list, like its tabs.
      pinnedLocations: loadPins(campaign.id),
      locationNames: { relations: {}, 'dm-notes': {} },
      paneIds, activePaneId,
      splitRatio: saved?.splitRatio ?? 0.5,
    })
    // Live panes restore their own tabs; a second pane restored from disk
    // initialises itself when its provider mounts.
    forEachPane(p => p._enterCampaign(campaign))
    get().loadSessions(campaign.id)
    get().loadArcs(campaign.id)
    get().loadAllArticles()
    get().loadPlayers()
    get().loadGrants()
    get().loadSoundBoards(campaign.id)
    get().loadLocationNames(campaign.id)
  },

  createCampaign: async (data, seedMonsters = true) => {
    const campaign = await window.api.createCampaign({ ...data, cover_image: null })
    if (seedMonsters) {
      const starters = getStarterMonsters(data.system)
      if (starters.length > 0) {
        // Seed the default loot tables and build a name → id map
        const lootTables = await window.api.resetDefaultTables(campaign.id)
        const lootTableByName = Object.fromEntries(lootTables.map(t => [t.name, t.id]))

        // Build a map of bundled creature portrait images keyed by lowercased-hyphenated title
        const creatureImages = await window.api.listCreatureImages()

        await Promise.all(
          starters.map(m => {
            const imageKey = m.title.toLowerCase().replace(/\s+/g, '-')
            const portrait_image = creatureImages[imageKey] ?? null

            // Build a merged, deduplicated tags array:
            //  • explicit tags from the data (comma-separated string)
            //  • tags derived from every plain-text track value
            // getTrackTags comes from shared/tracks.ts — the same derivation the
            // wiki UI and the player-site exporter use, so seeded creatures can't
            // start out tagged differently from ones the DM writes by hand.
            const explicitTags = m.tags
              ? m.tags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)
              : []
            const tags = JSON.stringify(Array.from(new Set([...explicitTags, ...getTrackTags(m.tracks)])))

            return window.api.createArticle({
              campaign_id: campaign.id,
              title: m.title,
              article_type: 'creature',
              tags,
              tracks: JSON.stringify(m.tracks),
              // Store variants array as statblock JSON for creature articles
              statblock: JSON.stringify(m.variants.map((v, i) => ({
                id: `variant_${Date.now()}_${i}`,
                name: v.name,
                cr: v.cr,
                statblock: v.statblock,
                loot_table_id: lootTableByName[v.loot_table_name] ?? null,
                loot_table: JSON.stringify({ name: v.name, items: v.loot_items ?? [] }),
              }))),
              content: m.content,
              portrait_image,
            })
          })
        )
      }
    }
    await get().loadCampaigns()
  },

  updateCampaign: async (id, data) => {
    const updated = await window.api.updateCampaign(id, data)
    set(s => ({
      campaigns: s.campaigns.map(c => c.id === id ? updated : c),
      currentCampaign: s.currentCampaign?.id === id ? updated : s.currentCampaign,
    }))
  },

  deleteCampaign: async (id) => {
    await window.api.deleteCampaign(id)
    clearCampaignAppearance(id)
    try { localStorage.removeItem(backdropKey(id)) } catch { /* nothing to do */ }
    if (loadLastCampaignId() === id) saveLastCampaignId(null)
    set(s => ({
      campaigns: s.campaigns.filter(c => c.id !== id),
      currentCampaign: null,
    }))
    forEachPane(p => p._onCampaignDeleted(id))
  },

  // ── Sessions ────────────────────────────────────────────────────────────────

  sessions: [],
  drafts: [],

  loadSessions: async (campaignId) => {
    const all = await window.api.getSessions(campaignId)
    // Drafts ("future sessions") are kept in a separate bucket so they stay out
    // of the sequenced list, the timeline, and the hub until promoted.
    set({
      sessions: all.filter(s => !s.is_draft),
      drafts: all.filter(s => s.is_draft),
    })
  },

  createSession: async (data) => {
    const { currentCampaign } = get()
    if (!currentCampaign) return
    await window.api.createSession({ campaign_id: currentCampaign.id, notes: '', ...data })
    await get().loadSessions(currentCampaign.id)
    await get().loadCampaigns()
  },

  updateSession: async (id, data) => {
    await window.api.updateSession(id, data)
    set(s => ({
      sessions: s.sessions.map(s2 => s2.id === id ? { ...s2, ...data } : s2),
      drafts: s.drafts.map(d => d.id === id ? { ...d, ...data } : d),
    }))
    forEachPane(p => p._onSessionUpdated(id, data))
  },

  patchSessionInMemory: (id, data) => {
    set(s => ({
      sessions: s.sessions.map(s2 => s2.id === id ? { ...s2, ...data } : s2),
      drafts: s.drafts.map(d => d.id === id ? { ...d, ...data } : d),
    }))
    forEachPane(p => p._patchCurrentSession(id, data))
  },

  promoteSession: async (id) => {
    await window.api.promoteSession(id)
    const { currentCampaign } = get()
    if (currentCampaign) await get().loadSessions(currentCampaign.id)
    await get().loadCampaigns()
  },

  reorderDrafts: async (orders) => {
    // Optimistic: apply new sort_order locally and re-sort the prep list.
    set(s => ({
      drafts: s.drafts
        .map(d => {
          const o = orders.find(x => x.id === d.id)
          return o ? { ...d, sort_order: o.sort_order } : d
        })
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    }))
    await window.api.reorderDrafts(orders)
  },

  deleteSession: async (id) => {
    await window.api.deleteSession(id)
    const { currentCampaign } = get()
    if (currentCampaign) await get().loadSessions(currentCampaign.id)
    forEachPane(p => p._onSessionDeleted(id))
    await get().loadCampaigns()
  },

  // ── Arcs ─────────────────────────────────────────────────────────────────────

  arcs: [],

  lastUsedArcId: (() => {
    try { return JSON.parse(localStorage.getItem('dmforge:last-arc-id') ?? '{}') } catch { return {} }
  })(),

  loadArcs: async (campaignId) => {
    const arcs = await window.api.getArcs(campaignId)
    set({ arcs })
  },

  createArc: async (data) => {
    const { currentCampaign } = get()
    if (!currentCampaign) return
    await window.api.createArc({ campaign_id: currentCampaign.id, ...data })
    await get().loadArcs(currentCampaign.id)
  },

  updateArc: async (id, data) => {
    await window.api.updateArc(id, data)
    set(s => ({ arcs: s.arcs.map(a => a.id === id ? { ...a, ...data } : a) }))
  },

  reorderArcs: async (orders) => {
    // Optimistic: apply new sort_order locally, then persist.
    set(s => ({
      arcs: s.arcs.map(a => {
        const o = orders.find(x => x.id === a.id)
        return o ? { ...a, sort_order: o.sort_order } : a
      }),
    }))
    await window.api.reorderArcs(orders)
  },

  deleteArc: async (id) => {
    const result = await window.api.deleteArc(id)
    if (result.success) {
      const { currentCampaign } = get()
      if (currentCampaign) {
        await get().loadArcs(currentCampaign.id)
        await get().loadSessions(currentCampaign.id)
      }
    }
  },

  setLastUsedArcId: (campaignId, arcId) => {
    set(s => {
      const updated = { ...s.lastUsedArcId, [campaignId]: arcId }
      try { localStorage.setItem('dmforge:last-arc-id', JSON.stringify(updated)) } catch {}
      return { lastUsedArcId: updated }
    })
  },

  // ── Article index ───────────────────────────────────────────────────────────

  allArticles: [],

  loadAllArticles: async () => {
    const { currentCampaign } = get()
    if (!currentCampaign) { set({ allArticles: [] }); return }
    const allArticles = await window.api.getArticlesList({ campaignId: currentCampaign.id })
    set({ allArticles })
  },

  getArticleBacklinks: async (title) => {
    const { currentCampaign } = get()
    if (!currentCampaign) return []
    return window.api.getArticleBacklinks(title, currentCampaign.id)
  },

  // ── Players & visibility ────────────────────────────────────────────────────

  players: [],
  grants: [],

  tableCastOpen: false,
  setTableCastOpen: (tableCastOpen) => set({ tableCastOpen }),

  tableStatus: { open: false, displayId: null, mode: null, fullscreen: false, screen: null },
  setTableStatus: (tableStatus) => set({ tableStatus }),

  castMapId: null,
  castMapName: '',
  castImage: null,
  castGrid: null,
  castGridSource: null,
  mapGrids: {},
  castViewport: { panX: 0, panY: 0 },
  tableCalibration: { ...DEFAULT_CALIBRATION, ...loadGridPrefs() },

  castPois: [],
  castShapes: [],
  castWalls: [],
  castViewers: [],
  // Fog is switched on per cast (castMap), not remembered: a map that was cast
  // with fog off last night must not come up fully lit tonight.
  castShowFog: false,
  // Never restored as on: the toggle is a safety, and a new session should not
  // inherit last night's "show everything". castMap also resets it per cast.
  castShowPois: false,
  wallRevision: {},

  setCastShowFog: (castShowFog) => {
    set({ castShowFog })
    resendScene(get)
  },

  addCastViewer: (point) => {
    set(s => ({ castViewers: [...s.castViewers, point] }))
    resendScene(get)
  },

  moveCastViewer: (index, point) => {
    set(s => ({ castViewers: s.castViewers.map((v, i) => i === index ? point : v) }))
    resendScene(get)
  },

  removeCastViewer: (index) => {
    set(s => ({ castViewers: s.castViewers.filter((_, i) => i !== index) }))
    resendScene(get)
  },

  clearCastViewers: () => {
    set({ castViewers: [] })
    resendScene(get)
  },

  toggleCastDoor: async (wallId) => {
    const wall = get().castWalls.find(w => w.id === wallId)
    if (!wall || wall.kind !== 'door') return
    const door_open = wall.door_open ? 0 : 1
    set(s => ({ castWalls: s.castWalls.map(w => w.id === wallId ? { ...w, door_open } : w) }))
    resendScene(get)
    // Persist too, so the state survives the next cast and the canvas agrees.
    await window.api.updateWall(wallId, { door_open })
  },

  setCastShowPois: (castShowPois) => {
    set({ castShowPois })
    resendScene(get)
  },

  bumpWalls: (mapId) => {
    const next = (get().wallRevision[mapId] ?? 0) + 1
    set(s => ({ wallRevision: { ...s.wallRevision, [mapId]: next } }))
    return next
  },

  castMap: async (map, visible) => {
    if (!map.image_path) return
    const url = await window.api.getImagePath(map.image_path)
    const natural = await measureImage(url)
    const animationUrl = map.animation_path ? await window.api.getImagePath(map.animation_path) : undefined
    // A grid set this run wins over the row the caller happened to be holding.
    const editedGrid = get().mapGrids[map.id]
    const gridJson = editedGrid !== undefined ? editedGrid : map.grid
    const grid = parseMapGrid(gridJson)
    const castGridSource = parseStoredGrid(gridJson)?.source ?? null
    // Snapshot, not a live view: what the players see stays put while the DM
    // carries on toggling layers to plan the next scene.
    const ghostIds = new Set(visible?.ghostIds ?? [])
    const castPois = (visible?.pois ?? []).map(p => projectPOI(p, ghostIds.has(p.id)))
    const castShapes = projectShapes(visible?.shapes ?? [], visible?.shapeLayers ?? [])
    const castWalls = visible?.walls ?? []
    // Viewers are cleared on a new cast: last scene's party position is
    // meaningless on a different map, and stale fog is worse than none.
    const castViewers: { x: number; y: number }[] = []
    // Every new cast starts with points & regions hidden from the players, so a
    // forgotten toggle can never leak a secret onto the table.
    // Fog starts on whenever the map has walls to fog with, so the table is
    // black until the party is placed. A wall-less map has nothing to hide
    // behind, and a black table with no way to light it would just be broken.
    const cd = castDefaults.get()
    set({
      castShowPois: false,
      castShowFog: castWalls.length > 0 && cd.fogOnCast,
      castMapId: map.id,
      castMapName: map.name,
      castImage: { url, animationUrl, natural },
      castGrid: grid,
      castGridSource,
      castViewport: { panX: 0, panY: 0 },
      castPois,
      castShapes,
      castWalls,
      castViewers,
    })
    // Calibration first: a table window opening for the first time should not
    // paint one scene at the default scale and then jump.
    if (cd.gridOnCast !== 'remember') get().setTableCalibration({ showGrid: cd.gridOnCast === 'on' })
    sendCast(calibrationMessage(get().tableCalibration))
    sendCast(viewportMessage({ panX: 0, panY: 0 }))
    sendCast(sceneMessage({
      mapId: map.id, imageUrl: url, ...(animationUrl ? { animationUrl } : {}), natural, grid,
      pois: get().castShowPois ? castPois : [],
      shapes: get().castShowPois ? castShapes : [],
      fog: get().castShowFog ? projectFog(castWalls, castViewers) : null,
    }))
    // Casting means "show this", so a closed table is opened rather than
    // silently ignored. Placement and the single-screen fallback are the main
    // process's call — see electron/main/vtt.ts.
    if (!get().tableStatus.open) {
      // Left to the main process (a second display if there is one) unless the DM
      // asked in Settings for the main screen.
      let displayId: number | null = null
      if (cd.tableDisplay === 'primary') {
        const ds = await window.api.vttListDisplays()
        displayId = ds.find(d => d.primary)?.id ?? null
      }
      const status = await window.api.vttOpen(displayId)
      set({ tableStatus: status })
    }
  },

  blankTable: () => {
    set({
      castMapId: null, castMapName: '', castImage: null, castGrid: null, castGridSource: null,
      castPois: [], castShapes: [], castWalls: [], castViewers: [],
    })
    sendCast(sceneMessage(null))
  },

  setCastGrid: (castGrid) => {
    set({ castGrid })
    resendScene(get)
  },

  saveMapGrid: (mapId, grid) => {
    const json = grid ? serializeStoredGrid(grid) : null
    set(s => ({ mapGrids: { ...s.mapGrids, [mapId]: json } }))
    // Through the projection, so only square and offsets reach the table.
    if (get().castMapId === mapId) {
      set({ castGridSource: grid?.source ?? null })
      get().setCastGrid(parseMapGrid(json))
    }
    const pending = gridSaveTimers.get(mapId)
    if (pending) clearTimeout(pending.timer)
    gridSaveTimers.set(mapId, {
      json,
      timer: setTimeout(() => {
        gridSaveTimers.delete(mapId)
        void window.api.updateMap(mapId, { grid: json })
      }, GRID_SAVE_DELAY_MS),
    })
  },

  setCastViewport: (castViewport) => {
    set({ castViewport })
    sendCast(viewportMessage(castViewport))
  },

  setTableCalibration: (patch) => {
    const tableCalibration = { ...get().tableCalibration, ...patch }
    set({ tableCalibration })
    // pxPerInch is per display and saved against its id by the panel; the look
    // of the grid is a global preference and saved here.
    saveGridPrefs({
      showGrid: tableCalibration.showGrid,
      gridColor: tableCalibration.gridColor,
      gridOpacity: tableCalibration.gridOpacity,
      poiLabelSize: tableCalibration.poiLabelSize,
      fogOpacity: tableCalibration.fogOpacity,
      mapBackdrop: tableCalibration.mapBackdrop,
    })
    sendCast(calibrationMessage(tableCalibration))
  },

  loadPlayers: async () => {
    const { currentCampaign } = get()
    if (!currentCampaign) { set({ players: [] }); return }
    const players = await window.api.getPlayers(currentCampaign.id)
    set({ players })
  },

  loadGrants: async () => {
    const { currentCampaign } = get()
    if (!currentCampaign) { set({ grants: [] }); return }
    const grants = await window.api.getVisibilityGrants(currentCampaign.id)
    set({ grants })
  },

  createPlayer: async (data) => {
    const { currentCampaign } = get()
    if (!currentCampaign) return
    await window.api.createPlayer({ campaign_id: currentCampaign.id, ...data })
    await get().loadPlayers()
  },

  updatePlayer: async (id, data) => {
    await window.api.updatePlayer(id, data)
    await get().loadPlayers()
  },

  deletePlayer: async (id) => {
    await window.api.deletePlayer(id)
    // Deleting a player cascades their grants in the DB — refresh both caches.
    await get().loadPlayers()
    await get().loadGrants()
  },

  setEntityAudience: async (entityType, entityId, grantees) => {
    const { currentCampaign } = get()
    if (!currentCampaign) return
    await window.api.setEntityAudience(currentCampaign.id, entityType, entityId, grantees)
    const grants = await window.api.getVisibilityGrants(currentCampaign.id)
    set({ grants })
  },

  // ── World map focus ─────────────────────────────────────────────────────────

  worldMapFocusRequest: null,
  requestWorldMapFocus: (poiId) => set({
    worldMapFocusRequest: poiId == null ? null : { poiId, nonce: Date.now() },
  }),

  // ── Soundboard ──────────────────────────────────────────────────────────────

  soundboardOpen: false,
  setSoundboardOpen: (soundboardOpen) => set({ soundboardOpen }),
  soundboardMinimized: false,
  setSoundboardMinimized: (soundboardMinimized) => set({ soundboardMinimized }),

  soundLinkRequest: null,
  // Opening the widget for a link comes up as the pill — the click is a
  // shortcut, not a request to cover the notes with the full board.
  requestSoundLink: (soundId) => set(s => ({
    soundboardOpen: true,
    soundboardMinimized: s.soundboardOpen ? s.soundboardMinimized : true,
    soundLinkRequest: { soundId, nonce: Date.now() },
  })),
  clearSoundLinkRequest: () => set({ soundLinkRequest: null }),

  soundBoards: [],
  soundsVersion: 0,
  bumpSoundsVersion: () => set(s => ({ soundsVersion: s.soundsVersion + 1 })),

  loadSoundBoards: async (campaignId) => {
    set({ soundBoards: await window.api.getSoundBoards(campaignId) })
  },

  createSoundBoard: async (name) => {
    const { currentCampaign } = get()
    if (!currentCampaign) return null
    const board = await window.api.createSoundBoard({ campaign_id: currentCampaign.id, name })
    set(s => ({ soundBoards: [...s.soundBoards, board] }))
    return board
  },

  updateSoundBoard: async (id, data) => {
    const updated = await window.api.updateSoundBoard(id, data)
    set(s => ({ soundBoards: s.soundBoards.map(b => b.id === id ? { ...b, ...updated } : b) }))
  },

  deleteSoundBoard: async (id) => {
    await window.api.deleteSoundBoard(id)
    set(s => ({
      soundBoards: s.soundBoards.filter(b => b.id !== id),
      // The board is gone; any session pointing at it falls back to the library.
      sessions: s.sessions.map(x => x.soundboard_id === id ? { ...x, soundboard_id: null } : x),
      drafts:   s.drafts.map(x   => x.soundboard_id === id ? { ...x, soundboard_id: null } : x),
    }))
    forEachPane(p => p._onSoundBoardDeleted(id))
  },

  // ── Stat block overlays ─────────────────────────────────────────────────────

  statBlockOverlays: [],
  openStatBlockOverlay: (articleId, overrides) => {
    const id = `${articleId}:${overrides?.name ?? ''}`
    set(s => {
      // Already open — don't duplicate (same dedup logic as the old BrowserWindow)
      if (s.statBlockOverlays.some(o => o.id === id)) return s
      return { statBlockOverlays: [...s.statBlockOverlays, { id, articleId, statblockOverride: overrides?.statblock, nameOverride: overrides?.name }] }
    })
  },
  closeStatBlockOverlay: (id) => set(s => ({ statBlockOverlays: s.statBlockOverlays.filter(o => o.id !== id) })),

  // ── UI preferences ──────────────────────────────────────────────────────────

  bgStyle: loadBackdrop(loadLastCampaignId()),
  // Part of the look, so it lands on the open campaign like every other edit.
  setBgStyle: (bgStyle) => { saveBackdrop(bgStyle, get().currentCampaign?.id); set({ bgStyle }) },

  appearance: loadAppearance(loadLastCampaignId()),
  themeVersion: 0,
  recentAccents: (() => {
    try { return JSON.parse(localStorage.getItem(RECENT_ACCENTS_KEY) ?? '[]') } catch { return [] }
  })(),

  // One path for every appearance change: persist, write the CSS vars, refresh
  // the live section-accent record, then bump `themeVersion`. The bump is what
  // re-renders the tree — section colours are read as plain hex during render
  // (they get concatenated into rgba suffixes and canvas fills), so CSS vars
  // alone would leave those sites showing the old colour until something else
  // re-rendered them.
  setAppearance: (patch) => {
    const prev = get().appearance
    const next = { ...prev, ...patch }
    // Edits land on the open campaign only (the app-wide look when none is open).
    saveAppearance(next, get().currentCampaign?.id)
    applyAppearance(next)
    // Trying colours is a back-and-forth, so the ones you passed through stay
    // one click away instead of having to be found in the wheel again.
    let recentAccents = get().recentAccents
    if (next.accent !== prev.accent) {
      recentAccents = [prev.accent, ...recentAccents.filter(c => c !== prev.accent && c !== next.accent)].slice(0, 6)
      localStorage.setItem(RECENT_ACCENTS_KEY, JSON.stringify(recentAccents))
    }
    set(s => ({ appearance: next, recentAccents, themeVersion: s.themeVersion + 1 }))
  },

  settingsTab: null,
  setSettingsTab: (settingsTab) => set({ settingsTab }),

  // Back to the app's original look — gold on parchment, no tint, stock section
  // colours, no backdrop texture. Covers everything the Appearance tab owns
  // except hints, which is a help preference rather than an appearance one.
  resetAppearance: () => {
    // The design is a mode, not a colour choice: resetting colours keeps it.
    // Design choices are modes, not colours, so a colour reset keeps them.
    const { design, parchment, gloss, dropCap, dropCapLines, dropCapNotes } = get().appearance
    const next = { ...DEFAULT_APPEARANCE, design, parchment, gloss, dropCap, dropCapLines, dropCapNotes }
    saveAppearance(next, get().currentCampaign?.id)
    applyAppearance(next)
    saveBackdrop('none', get().currentCampaign?.id)
    set(s => ({ appearance: next, bgStyle: 'none', themeVersion: s.themeVersion + 1 }))
  },

  showHints: localStorage.getItem('dmforge:show-hints') !== 'false',
  setShowHints: (v) => {
    localStorage.setItem('dmforge:show-hints', String(v))
    // Re-enabling hints brings back any that were individually dismissed.
    if (v) { localStorage.removeItem('dmforge:dismissed-hints'); set({ showHints: v, dismissedHints: [] }) }
    else set({ showHints: v })
  },
  dismissedHints: (() => {
    try { return JSON.parse(localStorage.getItem('dmforge:dismissed-hints') ?? '[]') } catch { return [] }
  })(),
  dismissHint: (key) => set(s => {
    if (s.dismissedHints.includes(key)) return s
    const next = [...s.dismissedHints, key]
    localStorage.setItem('dmforge:dismissed-hints', JSON.stringify(next))
    return { dismissedHints: next }
  }),

  searchOpen: false,
  setSearchOpen: (searchOpen) => set({ searchOpen }),

  locationNames: { relations: {}, 'dm-notes': {} },

  publishLocationNames: (kind, entries) => set(s => {
    const current = s.locationNames[kind]
    // Skip the write when nothing actually changed — these publish from render
    // effects, and churning the store would re-render every tab strip.
    const keys = Object.keys(entries)
    if (keys.length === Object.keys(current).length && keys.every(k => current[+k] === entries[+k])) return s
    return { locationNames: { ...s.locationNames, [kind]: entries } }
  }),

  loadLocationNames: async (campaignId) => {
    const [webs, pages] = await Promise.all([
      window.api.getRelationWebs(campaignId).catch(() => []),
      window.api.getDMNotesPages(campaignId).catch(() => []),
    ])
    set({
      locationNames: {
        relations: Object.fromEntries((webs as { id: number; name: string }[]).map(w => [w.id, w.name])),
        'dm-notes': Object.fromEntries((pages as { id: number; title: string }[]).map(p => [p.id, p.title])),
      },
    })
  },

  // ── Panes ───────────────────────────────────────────────────────────────────

  paneIds: ['p0'],
  activePaneId: 'p0',
  splitRatio: 0.5,
  paneSeed: {},

  splitPane: (seed) => {
    const s = get()
    if (s.paneIds.length > 1) return                       // capped at two
    const next = ALL_PANE_IDS.find(id => !s.paneIds.includes(id))
    if (!next) return
    setActivePaneId(next)
    set({
      paneIds: [...s.paneIds, next],
      activePaneId: next,
      // With no explicit target, a pane opening from empty starts at the
      // campaign hub — a launchpad. Duplicating whatever you were already
      // looking at just gives you the same page twice. An explicit seed (Stage
      // 4's "open in other pane") still wins.
      ...(seed ? { paneSeed: { ...s.paneSeed, [next]: seed } } : {}),
    })
    // The new pane's store persists itself once it mounts and seeds.
  },

  closePane: (id) => {
    const s = get()
    if (s.paneIds.length < 2) return                       // never close the last pane
    const remaining = s.paneIds.filter(p => p !== id)
    const nextActive = remaining[0]
    setActivePaneId(nextActive)
    set({ paneIds: remaining, activePaneId: nextActive })
    get().persistWorkspace()
  },

  focusPane: (id) => {
    if (get().activePaneId === id) return
    setActivePaneId(id)
    set({ activePaneId: id })
  },

  setSplitRatio: (n) => set({ splitRatio: clampRatio(n) }),

  consumePaneSeed: (id) => {
    const seed = get().paneSeed[id] ?? null
    if (seed) set(s => {
      const next = { ...s.paneSeed }
      delete next[id]
      return { paneSeed: next }
    })
    return seed
  },

  persistWorkspace: () => {
    const { currentCampaign, paneIds, activePaneId, splitRatio } = get()
    saveWorkspace(currentCampaign?.id, { paneIds, activePaneId, splitRatio })
  },

  pinnedLocations: [],

  isPinned: (loc) => get().pinnedLocations.some(l => sameLocation(l, loc)),

  togglePin: (loc) => {
    const { pinnedLocations, currentCampaign } = get()
    const next = pinnedLocations.some(l => sameLocation(l, loc))
      ? pinnedLocations.filter(l => !sameLocation(l, loc))
      // Appended, not prepended: the list is curated, so its order should be the
      // order you built it in and not shuffle under you on every pin.
      : [...pinnedLocations, loc]
    set({ pinnedLocations: next })
    savePins(currentCampaign?.id, next)
  },

  reorderPins: (next) => {
    set({ pinnedLocations: next })
    savePins(get().currentCampaign?.id, next)
  },
}))
