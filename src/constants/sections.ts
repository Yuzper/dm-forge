// path: src/constants/sections.ts
// Single source of truth for the campaign-tool sections (Wiki, DM Notes, …):
// label, short label and icon per section, and which hub count it shows.
// Everything that renders a section entry point — sidebar rail, map-hub dock,
// campaign hub cards — derives from this config. Which sections a campaign
// actually shows depends on its modules; read the list through
// `useNavSections()` (src/modules/useModules.ts), not NAV_ITEMS directly.
//
// Sections have no colour of their own any more: they all use the accent
// (`var(--gold)` and its ramp; see docs/ui-conventions.md).
import { BookOpen, Sparkles, ShoppingBag, Network, Clock, Music2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { CampaignOverview } from '../types'

export type SectionView = 'wiki' | 'dm-notes' | 'loot-tables' | 'relations' | 'timeline' | 'soundboard'

export const SECTION_VIEWS: SectionView[] = [
  'wiki', 'dm-notes', 'loot-tables', 'relations', 'timeline', 'soundboard',
]

export const SECTION_LABELS: Record<SectionView, string> = {
  'wiki':        'Wiki',
  'dm-notes':    'DM Notes',
  'loot-tables': 'Random Tables',
  'relations':   'Webs',
  'timeline':    'Timeline',
  'soundboard':  'Soundboard',
}

export const SECTION_ICONS: Record<SectionView, LucideIcon> = {
  'wiki':        BookOpen,
  'dm-notes':    Sparkles,
  'loot-tables': ShoppingBag,
  'relations':   Network,
  'timeline':    Clock,
  'soundboard':  Music2,
}

/** Shorter labels for the map hub's dock, which is a pill, not a page. */
const SHORT_LABELS: Partial<Record<SectionView, string>> = {
  'dm-notes':    'Notes',
  'loot-tables': 'Tables',
  'soundboard':  'Sound',
}

/** The hub count each section shows: which overview field, and its noun. */
const COUNTS: Partial<Record<SectionView, { key: keyof CampaignOverview; noun: string }>> = {
  'wiki':        { key: 'articles',   noun: 'article' },
  'dm-notes':    { key: 'notes',      noun: 'note' },
  'loot-tables': { key: 'lootTables', noun: 'table' },
  'relations':   { key: 'webs',       noun: 'web' },
  'soundboard':  { key: 'boards',     noun: 'board' },
}

export interface NavItem {
  view: SectionView
  label: string
  shortLabel: string
  icon: LucideIcon
  count?: { key: keyof CampaignOverview; noun: string }
}

export const NAV_ITEMS: NavItem[] = SECTION_VIEWS.map(view => ({
  view,
  label: SECTION_LABELS[view],
  shortLabel: SHORT_LABELS[view] ?? SECTION_LABELS[view],
  icon: SECTION_ICONS[view],
  count: COUNTS[view],
}))

/** "3 notes", or undefined when there are none, for the hub docks. */
export function countLabel(item: NavItem, overview: CampaignOverview | null): string | undefined {
  if (!item.count || !overview) return undefined
  const n = overview[item.count.key]
  return n > 0 ? `${n} ${item.count.noun}${n !== 1 ? 's' : ''}` : undefined
}
