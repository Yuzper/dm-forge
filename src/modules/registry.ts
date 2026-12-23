// path: src/modules/registry.ts
// The optional feature modules a campaign can switch on or off. Wiki and
// Sessions are the baseline and are not modules. The plan, and which stage
// gates what, is in docs/modules-feasibility.md.
//
// What "off" means: the module's UI is hidden for that campaign, and that is
// all. Nothing is deleted, its IPC stays registered, and background upkeep
// (territory-web sync, the DM notes page made for each session) keeps running,
// so turning a module back on finds everything current. Rich-text extensions a
// module owns must stay registered in the editor too: TipTap loads a document
// holding a mark it doesn't know as an *empty* document, and autosave would
// then write that over the article.
//
// Module ids are persisted in campaigns.modules, so they never change. A module
// that owns a sidebar section uses that section's view id ('relations',
// 'loot-tables', …), the internal ids the rest of the app already uses whatever
// the UI calls them today.
import type { LucideIcon } from 'lucide-react'
import { Map as MapIcon, ScreenShare, Swords, Timer, Users } from 'lucide-react'
import { SECTION_ICONS, SECTION_LABELS, type SectionView } from '../constants/sections'

export type ModuleId =
  | 'maps' | 'table' | 'rules' | 'loot-tables' | 'dm-notes'
  | 'relations' | 'timeline' | 'clocks' | 'soundboard' | 'players'

export interface ModuleDef {
  id: ModuleId
  label: string
  description: string
  icon: LucideIcon
  /** Hard dependencies: the module counts as off while any of these is off. */
  requires?: ModuleId[]
  /** The sidebar section this module owns, if any. */
  section?: SectionView
}

function sectionModule(view: SectionView & ModuleId, description: string): ModuleDef {
  return { id: view, label: SECTION_LABELS[view], icon: SECTION_ICONS[view], description, section: view }
}

/** In the order the module picker lists them. */
export const MODULES: ModuleDef[] = [
  { id: 'maps', label: 'Maps', icon: MapIcon,
    description: 'Session and location maps, pins, regions, travel and the map hub.' },
  { id: 'table', label: "Players' screen", icon: ScreenShare, requires: ['maps'],
    description: 'Show maps on a second screen for your players, with walls, fog and a grid.' },
  { id: 'rules', label: 'Rules & Combat', icon: Swords,
    description: 'Game Rules (books, spells, home brew), rulings, stat blocks, item blocks, the bestiary, the combat tracker and encounter balance.' },
  sectionModule('loot-tables', 'Roll tables, and loot on articles and map pins.'),
  sectionModule('dm-notes', 'Private notes pages, including one for each session.'),
  sectionModule('relations', 'Relationship webs, family trees, hierarchies and article Connections.'),
  sectionModule('timeline', 'The campaign calendar, in-world dates and the chronicle.'),
  { id: 'clocks', label: 'Clocks', icon: Timer,
    description: 'Progress clocks on articles and the campaign hub.' },
  sectionModule('soundboard', 'Music and effect boards, and sound links in text.'),
  // Was "Player Pages" (a static site export) until the portal replaced it;
  // the id is stored in campaigns.modules, so it stays 'players'.
  { id: 'players', label: 'Player Portal', icon: Users,
    description: 'Players (in Campaign settings) and the player portal: what each player may see, items you give them, their notes and character builds.' },
]

export const MODULE_IDS: ModuleId[] = MODULES.map(m => m.id)

const BY_ID = Object.fromEntries(MODULES.map(m => [m.id, m])) as Record<ModuleId, ModuleDef>

export function moduleDef(id: ModuleId): ModuleDef {
  return BY_ID[id]
}

/** The module that owns a pane view, or null for the baseline and non-section views. */
export function moduleForView(view: string): ModuleId | null {
  return MODULES.find(m => m.section === view)?.id ?? null
}

// ── State ─────────────────────────────────────────────────────────────────────

/** What the campaign has chosen per module, before `requires` is applied. */
export type ModuleState = Record<ModuleId, boolean>

function readRaw(json: string | null | undefined): Record<string, unknown> {
  if (!json) return {}
  try {
    const raw = JSON.parse(json)
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

/** The stored choices. Anything missing or unreadable counts as on. */
export function parseModules(json: string | null | undefined): ModuleState {
  const raw = readRaw(json)
  return Object.fromEntries(MODULE_IDS.map(id => [id, raw[id] !== false])) as ModuleState
}

/**
 * The JSON to store after applying `patch`. Keys this version doesn't know are
 * kept, so a campaign edited here doesn't lose a choice a newer version made.
 */
export function writeModules(json: string | null | undefined, patch: Partial<ModuleState>): string {
  return JSON.stringify({ ...readRaw(json), ...patch })
}

/** In effect: chosen on, and so is everything it requires. */
export function isModuleOn(state: ModuleState, id: ModuleId): boolean {
  return state[id] && (BY_ID[id].requires ?? []).every(r => isModuleOn(state, r))
}

/** The patch that turns a module on, along with anything it requires. */
export function enablePatch(id: ModuleId): Partial<ModuleState> {
  const patch: Partial<ModuleState> = { [id]: true }
  for (const r of BY_ID[id].requires ?? []) Object.assign(patch, enablePatch(r))
  return patch
}

export function allModules(on: boolean): ModuleState {
  return Object.fromEntries(MODULE_IDS.map(id => [id, on])) as ModuleState
}
