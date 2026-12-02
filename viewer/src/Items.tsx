// The player's special items: what the DM gave them, with what each one does.
// Mundane gear stays on the paper sheet; this is only what the DM handed out.
import type { Bundle, PArticle, PItemBlock, PInventoryItem } from './types'
import { Highlighted } from './Highlighted'

export function itemSubtitle(ib: PItemBlock): string {
  const head = [ib.category, ib.rarity ? ib.rarity.toLowerCase() : ''].filter(Boolean).join(', ')
  if (!ib.requiresAttunement) return head
  const attune = ib.attunementNote.trim() ? `requires attunement ${ib.attunementNote.trim()}` : 'requires attunement'
  return head ? `${head} (${attune})` : `(${attune})`
}

// The rules of one item. Also shown at the bottom of the item's own page.
export function ItemBlock({ block }: { block: PItemBlock }) {
  const sub = itemSubtitle(block)
  return (
    <div className="item-block">
      {sub && <div className="ib-sub">{sub}</div>}
      {block.description.split(/\n+/).filter(p => p.trim()).map((p, i) => <p key={i}><Highlighted text={p} /></p>)}
      {block.properties.map((prop, i) => (
        <p key={i} className="ib-prop">
          {prop.name && <strong className="ib-prop-name">{prop.name}. </strong>}<Highlighted text={prop.desc} />
        </p>
      ))}
    </div>
  )
}

function Holding({ held }: { held: PInventoryItem }) {
  if (held.quantity <= 1 && !held.attuned && !held.note) return null
  return (
    <div className="ib-holding">
      {held.quantity > 1 && <span className="ib-badge">×{held.quantity}</span>}
      {held.attuned && <span className="ib-badge ib-attuned">Attuned</span>}
      {held.note && <span className="ib-note">“{held.note}”</span>}
    </div>
  )
}

export function ItemsView({ bundle, onOpen }: { bundle: Bundle; onOpen: (id: number) => void }) {
  const byId = new Map<number, PArticle>(bundle.articles.map(a => [a.id, a]))
  const held = (bundle.inventory ?? [])
    .map(h => ({ h, a: byId.get(h.articleId) }))
    .filter((x): x is { h: PInventoryItem; a: PArticle } => !!x.a)
    .sort((x, y) => x.a.title.localeCompare(y.a.title))

  return (
    <div className="items">
      <h1 className="title">Items</h1>
      <p className="items-sub">Special items your DM has given you. Everything else stays on your character sheet.</p>
      {held.length === 0 && <div className="empty-main" style={{ padding: 0 }}>Nothing yet.</div>}
      {held.map(({ h, a }) => (
        <div key={a.id} className="item-card">
          <div className="ic-head">
            <button className="ic-title" onClick={() => onOpen(a.id)} title="Open its page">{a.title}</button>
          </div>
          <Holding held={h} />
          {a.itemBlock
            ? <ItemBlock block={a.itemBlock} />
            : <div className="ib-sub">Its page has the details.</div>}
        </div>
      ))}
    </div>
  )
}

// One line on an item's own page: "In your inventory · ×2 · Attuned".
export function HeldLine({ held }: { held: PInventoryItem }) {
  return (
    <div className="ib-held-line">
      In your inventory{held.quantity > 1 ? ` · ×${held.quantity}` : ''}{held.attuned ? ' · Attuned' : ''}
      {held.note && <span className="ib-note"> · “{held.note}”</span>}
    </div>
  )
}
