// path: src/components/InventoryManager.tsx
// The "Given items" section of the Players window: every special item the DM
// has handed out, with quantity, attunement and a note the player sees. Items
// are item/artifact articles; mundane gear stays on the paper sheet.
import { useEffect, useState } from 'react'
import { Gift, Trash2, Plus, ChevronRight } from 'lucide-react'
import { useStore } from '../store/store'
import type { InventoryEntry, Player } from '../types'

const GIVABLE = new Set(['item', 'artifact'])

function Row({ entry, playerName, onChange, onRemove }: {
  entry: InventoryEntry
  playerName: string
  onChange: (id: number, data: { quantity?: number; attuned?: boolean; note?: string }) => void
  onRemove: (id: number) => void
}) {
  const [qty, setQty] = useState(String(entry.quantity))
  const [note, setNote] = useState(entry.note)
  useEffect(() => { setQty(String(entry.quantity)); setNote(entry.note) }, [entry.id, entry.quantity, entry.note])

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 52px 70px 1.4fr auto', gap: 8, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-primary)' }} title={entry.article_title}>
        {entry.article_title}
      </span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>{playerName}</span>
      <input className="input" value={qty} inputMode="numeric" title="Quantity"
        onChange={e => setQty(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={() => { const n = Math.max(1, Number(qty) || 1); setQty(String(n)); if (n !== entry.quantity) onChange(entry.id, { quantity: n }) }}
        style={{ height: 26, fontSize: 11, textAlign: 'center' }} />
      <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>
        <input type="checkbox" checked={!!entry.attuned} onChange={e => onChange(entry.id, { attuned: e.target.checked })} />
        Attuned
      </label>
      <input className="input" value={note} placeholder="Note the player sees"
        onChange={e => setNote(e.target.value)} onBlur={() => { if (note !== entry.note) onChange(entry.id, { note }) }}
        style={{ height: 26, fontSize: 11 }} />
      <button className="btn btn-sm btn-ghost" title="Take the item back" onClick={() => onRemove(entry.id)}><Trash2 size={12} /></button>
    </div>
  )
}

export default function InventoryManager({ players }: { players: Player[] }) {
  const currentCampaign = useStore(s => s.currentCampaign)
  const allArticles = useStore(s => s.allArticles)
  const [entries, setEntries] = useState<InventoryEntry[]>([])
  const [open, setOpen] = useState(false)
  const [itemId, setItemId] = useState<number | ''>('')
  const [playerId, setPlayerId] = useState<number | ''>('')

  const load = async () => {
    if (currentCampaign) setEntries(await window.api.getInventory(currentCampaign.id))
  }
  useEffect(() => { load() }, [currentCampaign?.id])

  const items = allArticles.filter(a => GIVABLE.has(a.article_type)).sort((a, b) => a.title.localeCompare(b.title))
  const nameFor = (id: number) => {
    const p = players.find(pl => pl.id === id)
    return p ? (p.display_name || p.username) : 'Removed player'
  }

  const give = async () => {
    if (!currentCampaign || itemId === '' || playerId === '') return
    const holders = entries.filter(e => e.article_id === itemId).map(e => e.player_id)
    if (!holders.includes(playerId)) {
      await window.api.setItemHolders(currentCampaign.id, itemId, [...holders, playerId])
    }
    setItemId('')
    await load()
  }
  const change = async (id: number, data: { quantity?: number; attuned?: boolean; note?: string }) => {
    const row = await window.api.updateInventoryItem(id, data)
    if (row) setEntries(es => es.map(e => (e.id === id ? row : e)))
  }
  const remove = async (id: number) => {
    await window.api.removeInventoryItem(id)
    setEntries(es => es.filter(e => e.id !== id))
  }

  return (
    <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 12 }}>
        <ChevronRight size={13} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform 120ms ease' }} />
        <Gift size={12} style={{ color: entries.length ? 'var(--gold)' : 'var(--text-muted)' }} />
        Given items <span style={{ color: 'var(--text-muted)' }}>({entries.length})</span>
      </button>

      {open && (
        <div style={{ marginTop: 10 }}>
          <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: '0 0 8px' }}>
            Special items only — mundane gear stays on the paper sheet. A player sees an item they hold,
            its page and its item stats, in their portal inventory after your next push.
          </p>
          {entries.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 52px 70px 1.4fr auto', gap: 8, fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', paddingBottom: 4 }}>
              <span>Item</span><span>Held by</span><span>Qty</span><span /><span>Note</span><span />
            </div>
          )}
          {entries.map(e => (
            <Row key={e.id} entry={e} playerName={nameFor(e.player_id)} onChange={change} onRemove={remove} />
          ))}

          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr auto', gap: 8, alignItems: 'center', marginTop: 10 }}>
            <select className="input" value={itemId} onChange={e => setItemId(e.target.value ? Number(e.target.value) : '')} style={{ height: 30, fontSize: 12 }}>
              <option value="">{items.length ? '— Item —' : 'No item pages yet'}</option>
              {items.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
            </select>
            <select className="input" value={playerId} onChange={e => setPlayerId(e.target.value ? Number(e.target.value) : '')} style={{ height: 30, fontSize: 12 }}>
              <option value="">— Player —</option>
              {players.map(p => <option key={p.id} value={p.id}>{p.display_name || p.username}</option>)}
            </select>
            <button className="btn btn-sm" onClick={give} disabled={itemId === '' || playerId === ''}><Plus size={13} /> Give</button>
          </div>
        </div>
      )}
    </div>
  )
}
