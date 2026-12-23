// Shapes mirror the publish pipeline's output (electron/main/ipc/publishCore.ts).

export interface PArticle {
  id: number
  title: string
  article_type: string
  content: string                 // TipTap JSON
  cover_image: string | null      // relative "images/…" path, or null
  portrait_image: string | null
  tags: string[]                  // track-derived only
  infoTracks?: { label: string; value: string }[]   // visible track fields
  milestones?: { label: string; date: string }[]    // visible subtracks
  statblock?: string              // present only for the player's own PC
  updated_at: string
  // Fingerprint of everything above, as this player receives it. Drives the
  // "since your last visit" diff; absent in bundles published before format 2,
  // where the code falls back to updated_at.
  hash?: string
  // 'you' = shared with this player alone (a personal grant, or their own
  // character). Absent in bundles published before the portal.
  audience?: 'party' | 'you'
  // Only on items this player holds.
  itemBlock?: PItemBlock
}

export interface PItemBlock {
  category: string
  rarity: string
  requiresAttunement: boolean
  attunementNote: string
  description: string
  properties: { name: string; desc: string; economy?: 'action' | 'bonus' | 'reaction' | 'other' }[]
}

// A special item the DM gave this player; `articleId` is its page.
export interface PInventoryItem {
  articleId: number
  quantity: number
  attuned: boolean
  note: string
}

export interface PPoi {
  id: number
  label: string
  x: number            // percent (0–100) of the map image
  y: number
  poi_type: string
  color: string
  size: number
  opacity: number
  articleId: number | null   // linked visible article, opened on click
  content: string            // redacted TipTap JSON
}

// A drawn region (kingdom border, district…). Geometry is in the same percent
// space as PPoi; 'ellipse' carries two bbox corners, 'polygon' its vertices.
export interface PShape {
  id: number
  label: string
  shape_type: 'polygon' | 'ellipse'
  points: string             // JSON [{x,y}] percent coords
  fill_color: string
  fill_opacity: number
  stroke_color: string
  stroke_width: number
  stroke_style: 'solid' | 'dashed'
  show_label: number
  articleId: number | null   // linked visible article, opened on click
  content: string            // redacted TipTap JSON
}

export interface PMap {
  id: number
  name: string
  image: string        // relative "images/…" path
  pois: PPoi[]
  shapes?: PShape[]    // absent in bundles published before drawing layers
}

export interface Bundle {
  player: { username: string; display_name: string; pc_article_id?: number | null }
  articles: PArticle[]
  backlinks: Record<number, { id: number; title: string }[]>
  tagIndex: Record<string, number[]>
  maps?: PMap[]
  inventory?: PInventoryItem[]
  // What the character builder needs (absent when the campaign has no rules
  // data): the ruleset id, the party level, and the books' content.
  // `packs` start with the campaign's spell list (its edition's spells and custom
  // spells); `sourcesOff`: books the DM switched off; `removedSpells`: spells the
  // DM took out of this campaign (Game Rules in DM Forge), `removedSubclasses`:
  // the same for single subclasses; `spellbookExtra`:
  // spellbook places the DM allows this player for copied spells (wizards).
  rules?: { ruleset: string | null; partyLevel: number | null; packs: any[]; sourcesOff?: string[]; removedSpells?: string[]; removedSubclasses?: string[]; spellbookExtra?: number } | null
  // The DM's previous rulings (Game Rules in DM Forge), in the order they were
  // made. Absent in bundles pushed before rulings existed.
  rulings?: PRuling[]
}

// One call the DM made at the table. `at`: when it was written down (ISO).
export interface PRuling { id: string; text: string; at: string }

// site.json, served by the portal server: the campaign's name for the login
// screen. The server does the gatekeeping; nothing here is secret.
export interface SiteInfo {
  format: number
  campaign: string
  mode?: 'portal'
  generatedAt?: string
}
