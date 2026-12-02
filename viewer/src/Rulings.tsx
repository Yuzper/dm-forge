// The DM's previous rulings: calls made at the table that hold from then on
// (DM Forge: Game Rules > Previous rulings). Rulings the player hasn't seen yet
// are counted in the page list and marked New here for the visit that shows
// them; what's been seen is remembered per player in localStorage.
import { useEffect, useState } from 'react'
import type { Bundle, PRuling } from './types'

const dayText = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

// Which rulings this player has seen, and a way to mark them all seen.
export function useRulingsSeen(bundle: Bundle) {
  const rulings = bundle.rulings ?? []
  const key = `rulings-seen:${bundle.player.username.toLowerCase().trim()}`
  const [seen, setSeen] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')) } catch { return new Set() }
  })
  const markSeen = () => {
    const ids = rulings.map(r => r.id)
    try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* private mode */ }
    setSeen(new Set(ids))
  }
  return { rulings, seen, unseen: rulings.filter(r => !seen.has(r.id)).length, markSeen }
}

// Typing the start of "rulings" asks for all of them, not for matching text.
const asksForAll = (q: string) => !q || 'rulings'.startsWith(q)

// Does a sidebar search reach the rulings? By their text, or by the word itself.
export function rulingsMatch(rulings: PRuling[], query: string): boolean {
  const q = query.trim().toLowerCase()
  return asksForAll(q) || rulings.some(r => r.text.toLowerCase().includes(q))
}

export function RulingsView({ rulings, seen, query, onSeen }: {
  rulings: PRuling[]; seen: Set<string>; query: string; onSeen: () => void
}) {
  // New on arrival keeps its mark for this visit, though it's now counted as seen.
  const [fresh] = useState(() => new Set(rulings.filter(r => !seen.has(r.id)).map(r => r.id)))
  useEffect(() => { onSeen() }, [])

  const q = query.trim().toLowerCase()
  const narrowed = !asksForAll(q)
  const shown = narrowed ? rulings.filter(r => r.text.toLowerCase().includes(q)) : rulings

  return (
    <div className="items rulings">
      <h1 className="title">Rulings</h1>
      <p className="items-sub">
        Calls your DM has made at the table. They hold from now on, unless your DM says otherwise.
        {narrowed && <> Showing the ones that mention “{query.trim()}”.</>}
      </p>
      {shown.length === 0 && <div className="empty-main" style={{ padding: 0 }}>{narrowed ? 'None mention that.' : 'None yet.'}</div>}
      <ul className="rulings-list">
        {shown.map(r => (
          <li key={r.id}>
            <div className="ru-text">{r.text}</div>
            <div className="ru-meta">
              {dayText(r.at)}
              {fresh.has(r.id) && <span className="wn-label wn-new">New</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
