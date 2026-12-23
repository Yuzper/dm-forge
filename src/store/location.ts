// path: src/store/location.ts
// A Location is *where a tab is pointed*, stored by id rather than by embedded
// row. The pre-tabs HistoryEntry carried whole Campaign/Session objects, which
// was fine for an in-memory Recent list and wrong for something written to disk:
// the rows go stale, and a deleted session leaves a tab holding a ghost.
//
// Labels and icons are therefore derived at render time from the shared caches.
// A location whose row is gone resolves to null and renders as a dead tab the
// user can close, rather than crashing the strip.
import type { Session, ArticleSummary } from '../types'
import type { View } from './pane'

/**
 * The campaign pages that aren't sections of their own. 'settings', 'rules' and
 * 'players' are the three tabs of the one Campaign settings page: each is its
 * own subView so a tab, a pin or a link can land on a particular tab of it.
 */
export type CampaignSubView = 'hub' | 'sessions' | 'rulings' | 'settings' | 'rules' | 'players'

/** The subViews that render as Campaign settings. */
export function isCampaignSettings(subView: CampaignSubView | undefined): boolean {
  return subView === 'settings' || subView === 'rules' || subView === 'players'
}

export type Location =
  | { type: 'campaign'; subView?: CampaignSubView }
  | { type: 'session'; sessionId: number }
  | { type: 'article'; articleId: number }
  | { type: 'wiki' }
  | { type: 'relations'; webId?: number | null }
  | { type: 'dm-notes'; pageId?: number | null }
  | { type: 'loot-tables' }
  // Tabs saved before the vertical timeline may still carry the old drill-down
  // `level`/`orient` fields; they're ignored now.
  | { type: 'timeline' }
  | { type: 'soundboard' }

/**
 * Every Location type, for validating tabs and pins read back from disk. The
 * check below fails to compile if a new type is added to the union but not here.
 */
export const LOCATION_TYPES = [
  'campaign', 'session', 'article', 'wiki', 'relations',
  'dm-notes', 'loot-tables', 'timeline', 'soundboard',
] as const satisfies readonly Location['type'][]
type MissingLocationType = Exclude<Location['type'], typeof LOCATION_TYPES[number]>
const _allLocationTypesListed: [MissingLocationType] extends [never] ? true : MissingLocationType = true
void _allLocationTypesListed

/** Which pane `view` this location renders as. */
export function locationView(loc: Location): View {
  switch (loc.type) {
    case 'campaign': return 'campaign'
    case 'session':  return 'session'
    case 'article':  return 'wiki'
    default:         return loc.type
  }
}

/**
 * Same *place*, ignoring sub-position. Used to decide whether a navigation is a
 * new history step or a refinement of the current one — switching DM notes pages
 * shouldn't stack up back-entries, matching the old patchLastHistoryEntry.
 */
export function samePlace(a: Location, b: Location): boolean {
  if (a.type !== b.type) return false
  if (a.type === 'session')  return a.sessionId === (b as typeof a).sessionId
  if (a.type === 'article')  return a.articleId === (b as typeof a).articleId
  return true
}

/** Exact equality including sub-position, for dedupe in the Recent list. */
export function sameLocation(a: Location, b: Location): boolean {
  if (!samePlace(a, b)) return false
  if (a.type === 'campaign')  return (a.subView ?? 'hub') === ((b as typeof a).subView ?? 'hub')
  if (a.type === 'relations') return (a.webId ?? null) === ((b as typeof a).webId ?? null)
  if (a.type === 'dm-notes')  return (a.pageId ?? null) === ((b as typeof a).pageId ?? null)
  return true
}

export interface LocationCtx {
  campaignName?: string
  sessions: Session[]
  drafts: Session[]
  allArticles: ArticleSummary[]
  // id → display name for relation webs and DM notes pages, so two tabs of the
  // same kind are tellable apart. Absent names fall back to the generic label
  // rather than reading as a dead tab — the row exists, we just don't know it yet.
  locationNames?: { relations: Record<number, string>; 'dm-notes': Record<number, string> }
}

export function sessionLabel(s: Session): string {
  return s.is_draft
    ? `Future Session: ${s.name}`
    : `Session ${s.session_number}${s.session_sub ?? ''}: ${s.name}`
}

/**
 * Display text for a tab or Recent row. Returns null when the referenced row no
 * longer exists — the caller renders that as a dead tab.
 */
export function locationLabel(loc: Location, ctx: LocationCtx): string | null {
  switch (loc.type) {
    case 'campaign':
      if (isCampaignSettings(loc.subView)) return 'Campaign settings'
      if (loc.subView === 'rulings') return 'Rulings'
      return ctx.campaignName ?? 'Campaign'
    case 'wiki':        return 'Wiki'
    case 'relations':
      return (loc.webId != null && ctx.locationNames?.relations[loc.webId]) || 'Webs'
    case 'dm-notes':
      return (loc.pageId != null && ctx.locationNames?.['dm-notes'][loc.pageId]) || 'DM Notes'
    case 'loot-tables': return 'Random Tables'
    case 'timeline':    return 'Timeline'
    case 'soundboard':  return 'Soundboard'
    case 'session': {
      const s = [...ctx.sessions, ...ctx.drafts].find(x => x.id === loc.sessionId)
      return s ? sessionLabel(s) : null
    }
    case 'article': {
      const a = ctx.allArticles.find(x => x.id === loc.articleId)
      return a ? a.title : null
    }
  }
}

let seq = 0
export function newTabId(): string {
  return `t${Date.now().toString(36)}${(seq++).toString(36)}`
}
