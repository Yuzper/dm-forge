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
  // data): the ruleset id, the party level, and the DM's private rule packs.
  rules?: { ruleset: string | null; partyLevel: number | null; packs: any[] } | null
}

export interface EncryptedBundle {
  v: number
  salt: string   // base64
  iv: string     // base64
  ct: string     // base64 (ciphertext || 16-byte GCM tag)
}

// site.json. The static export writes one with the encryption parameters; the
// portal server answers with mode 'portal' and no crypto at all (the server
// does the gatekeeping there).
export interface SiteInfo {
  format: number
  campaign: string
  mode?: 'portal'
  generatedAt?: string
  kdf?: { name: string; hash: string; iterations: number; keyLen: number }
  cipher?: string
}
